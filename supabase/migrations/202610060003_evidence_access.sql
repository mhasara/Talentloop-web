-- Add the minimum evidence-resolution records needed for the three actors.
create table public.job_requirements (
  id uuid primary key default gen_random_uuid(),
  vacancy_id uuid not null references public.vacancies(id) on delete cascade,
  requirement_key text not null check(length(trim(requirement_key)) between 2 and 80),
  requirement_text text not null check(length(trim(requirement_text)) between 3 and 2000),
  priority text not null default 'REQUIRED' check(priority in ('REQUIRED','PREFERRED')),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  unique(vacancy_id,requirement_key),unique(id,vacancy_id)
);
create index job_requirements_vacancy on public.job_requirements(vacancy_id,priority,id);

create table public.candidate_evidence (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  requirement_id uuid references public.job_requirements(id),
  document_id uuid references public.candidate_documents(id),
  evidence_text text check(evidence_text is null or length(trim(evidence_text)) between 10 and 6000),
  submitted_by uuid not null references auth.users(id),
  status text not null default 'UNVERIFIED' check(status in ('UNVERIFIED','VERIFIED','REJECTED')),
  verified_by uuid references public.staff_profiles(user_id),
  verified_at timestamptz,
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  check(document_id is not null or evidence_text is not null),
  check((status='VERIFIED' and verified_by is not null and verified_at is not null)
    or (status<>'VERIFIED' and verified_by is null and verified_at is null))
);
create index candidate_evidence_application on public.candidate_evidence(application_id,created_at desc,id);
create index candidate_evidence_requirement on public.candidate_evidence(requirement_id,created_at desc,id);
create index candidate_evidence_document on public.candidate_evidence(document_id) where document_id is not null;

create table public.evidence_requests (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  requirement_id uuid not null references public.job_requirements(id),
  request_text text not null check(length(trim(request_text)) between 10 and 2000),
  status text not null default 'OPEN' check(status in ('OPEN','RESPONDED','CLOSED','CANCELLED')),
  requested_by uuid not null references public.staff_profiles(user_id),
  due_at timestamptz,
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  closed_at timestamptz
);
create index evidence_requests_application on public.evidence_requests(application_id,status,created_at desc,id);
create unique index evidence_requests_one_open on public.evidence_requests(application_id,requirement_id) where status='OPEN';

create table public.candidate_challenges (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  requirement_id uuid not null references public.job_requirements(id),
  statement text not null check(length(trim(statement)) between 20 and 4000),
  status text not null default 'OPEN' check(status in ('OPEN','ACCEPTED','DECLINED','WITHDRAWN')),
  submitted_by uuid not null references auth.users(id),
  reviewed_by uuid references public.staff_profiles(user_id),
  resolution text check(resolution is null or length(trim(resolution)) between 20 and 4000),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),reviewed_at timestamptz,
  check((status in ('ACCEPTED','DECLINED') and reviewed_by is not null and reviewed_at is not null and resolution is not null)
    or (status in ('OPEN','WITHDRAWN') and reviewed_by is null and reviewed_at is null))
);
create index candidate_challenges_application on public.candidate_challenges(application_id,status,created_at desc,id);

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  requirement_id uuid not null references public.job_requirements(id),
  instructions text not null check(length(trim(instructions)) between 20 and 6000),
  status text not null default 'ASSIGNED' check(status in ('ASSIGNED','SUBMITTED','REVIEWED','CANCELLED')),
  due_at timestamptz,
  assigned_by uuid not null references public.staff_profiles(user_id),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index assessments_application on public.assessments(application_id,status,created_at desc,id);
create unique index assessments_one_active on public.assessments(application_id,requirement_id) where status='ASSIGNED';

create table public.assessment_submissions (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null unique references public.assessments(id) on delete cascade,
  response_text text not null check(length(trim(response_text)) between 20 and 10000),
  submitted_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index assessment_submissions_candidate on public.assessment_submissions(submitted_by,created_at desc,id);

create table public.assessment_evaluations (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null unique references public.assessment_submissions(id) on delete cascade,
  outcome text not null check(outcome in ('SUPPORTED','PARTIAL','UNVERIFIED','CONTRADICTORY')),
  evidence_rationale text not null check(length(trim(evidence_rationale)) between 20 and 4000),
  reviewed_by uuid not null references public.staff_profiles(user_id),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index assessment_evaluations_reviewer on public.assessment_evaluations(reviewed_by,created_at desc,id);

-- Public request IDs cannot be trusted to establish ownership or job scope.
create function public.requirement_in_application(p_application uuid,p_requirement uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.applications a join public.job_requirements r on r.vacancy_id=a.vacancy_id
    where a.id=p_application and r.id=p_requirement)
$$;
revoke all on function public.requirement_in_application(uuid,uuid) from public,anon;
grant execute on function public.requirement_in_application(uuid,uuid) to authenticated;

create function public.validate_evidence_scope() returns trigger
language plpgsql security definer set search_path='' as $$
declare candidate_id uuid;
begin
  if new.requirement_id is not null and not public.requirement_in_application(new.application_id,new.requirement_id) then
    raise exception 'Requirement does not belong to application' using errcode='23503';
  end if;
  if tg_table_name='candidate_evidence' then
    if new.document_id is not null then
      select a.candidate_id into candidate_id from public.applications a where a.id=new.application_id;
      if not exists(select 1 from public.candidate_documents d where d.id=new.document_id
        and d.candidate_id=candidate_id and d.application_id=new.application_id) then
        raise exception 'Document does not belong to application' using errcode='23503';
      end if;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.validate_evidence_scope() from public;
create trigger candidate_evidence_scope before insert or update of application_id,requirement_id,document_id
  on public.candidate_evidence for each row execute function public.validate_evidence_scope();
create trigger evidence_request_scope before insert or update of application_id,requirement_id
  on public.evidence_requests for each row execute function public.validate_evidence_scope();
create trigger candidate_challenge_scope before insert or update of application_id,requirement_id
  on public.candidate_challenges for each row execute function public.validate_evidence_scope();
create trigger assessment_scope before insert or update of application_id,requirement_id
  on public.assessments for each row execute function public.validate_evidence_scope();

alter table public.job_requirements enable row level security;
alter table public.candidate_evidence enable row level security;
alter table public.evidence_requests enable row level security;
alter table public.candidate_challenges enable row level security;
alter table public.assessments enable row level security;
alter table public.assessment_submissions enable row level security;
alter table public.assessment_evaluations enable row level security;
revoke all on public.job_requirements,public.candidate_evidence,public.evidence_requests,
  public.candidate_challenges,public.assessments,public.assessment_submissions,public.assessment_evaluations
  from anon,authenticated;
grant select on public.job_requirements,public.candidate_evidence,public.evidence_requests,
  public.candidate_challenges,public.assessments,public.assessment_submissions,public.assessment_evaluations
  to authenticated;

create policy "candidate or hr reads job requirements" on public.job_requirements for select to authenticated
using(public.can_manage_vacancy(vacancy_id) or exists(select 1 from public.applications a
  where a.vacancy_id=job_requirements.vacancy_id and public.is_candidate_owner(a.candidate_id)));
create policy "candidate or hr reads submitted evidence" on public.candidate_evidence for select to authenticated
using(public.can_review_application(application_id) or exists(select 1 from public.applications a
  where a.id=application_id and public.is_candidate_owner(a.candidate_id)));
create policy "candidate or hr reads evidence requests" on public.evidence_requests for select to authenticated
using(public.can_review_application(application_id) or exists(select 1 from public.applications a
  where a.id=application_id and public.is_candidate_owner(a.candidate_id)));
create policy "candidate or hr reads challenges" on public.candidate_challenges for select to authenticated
using(public.can_review_application(application_id) or exists(select 1 from public.applications a
  where a.id=application_id and public.is_candidate_owner(a.candidate_id)));
create policy "candidate or hr reads assessments" on public.assessments for select to authenticated
using(public.can_review_application(application_id) or exists(select 1 from public.applications a
  where a.id=application_id and public.is_candidate_owner(a.candidate_id)));
create policy "candidate or hr reads assessment submissions" on public.assessment_submissions for select to authenticated
using(public.can_review_application((select a.application_id from public.assessments a where a.id=assessment_id))
  or submitted_by=auth.uid());
create policy "assigned hr reads assessment evaluations" on public.assessment_evaluations for select to authenticated
using(public.can_review_application((select a.application_id from public.assessment_submissions s
  join public.assessments a on a.id=s.assessment_id where s.id=submission_id)));

create function public.submit_candidate_evidence(p_application uuid,p_requirement uuid,p_text text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid;
begin
  if not exists(select 1 from public.applications a where a.id=p_application
    and a.stage not in ('HIRED','REJECTED','WITHDRAWN') and public.is_candidate_owner(a.candidate_id))
    or not public.requirement_in_application(p_application,p_requirement) then
    raise exception 'Owned active application and requirement required' using errcode='42501';
  end if;
  if length(trim(coalesce(p_text,''))) not between 10 and 6000 then raise exception 'Evidence text length is invalid'; end if;
  insert into public.candidate_evidence(application_id,requirement_id,evidence_text,submitted_by)
    values(p_application,p_requirement,trim(p_text),actor) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(actor,'CANDIDATE','CANDIDATE_EVIDENCE_SUBMITTED','candidate_evidence',result::text,
      jsonb_build_object('application_id',p_application,'requirement_id',p_requirement));
  return result;
end $$;
revoke all on function public.submit_candidate_evidence(uuid,uuid,text) from public,anon;
grant execute on function public.submit_candidate_evidence(uuid,uuid,text) to authenticated;

create function public.submit_candidate_challenge(p_application uuid,p_requirement uuid,p_statement text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid;
begin
  if not exists(select 1 from public.applications a where a.id=p_application
    and a.stage not in ('HIRED','REJECTED','WITHDRAWN') and public.is_candidate_owner(a.candidate_id))
    or not public.requirement_in_application(p_application,p_requirement) then
    raise exception 'Owned active application and requirement required' using errcode='42501';
  end if;
  if length(trim(coalesce(p_statement,''))) not between 20 and 4000 then raise exception 'Challenge statement length is invalid'; end if;
  insert into public.candidate_challenges(application_id,requirement_id,statement,submitted_by)
    values(p_application,p_requirement,trim(p_statement),actor) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(actor,'CANDIDATE','CANDIDATE_CHALLENGE_SUBMITTED','candidate_challenge',result::text,
      jsonb_build_object('application_id',p_application,'requirement_id',p_requirement));
  return result;
end $$;
revoke all on function public.submit_candidate_challenge(uuid,uuid,text) from public,anon;
grant execute on function public.submit_candidate_challenge(uuid,uuid,text) to authenticated;

create function public.submit_assessment_response(p_assessment uuid,p_response text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); target public.assessments%rowtype; result uuid;
begin
  select * into target from public.assessments where id=p_assessment and status='ASSIGNED' for update;
  if target.id is null or not exists(select 1 from public.applications a where a.id=target.application_id
    and a.stage not in ('HIRED','REJECTED','WITHDRAWN') and public.is_candidate_owner(a.candidate_id)) then
    raise exception 'Owned active assessment required' using errcode='42501';
  end if;
  if target.due_at is not null and target.due_at<now() then raise exception 'Assessment deadline passed'; end if;
  if length(trim(coalesce(p_response,''))) not between 20 and 10000 then raise exception 'Assessment response length is invalid'; end if;
  insert into public.assessment_submissions(assessment_id,response_text,submitted_by)
    values(p_assessment,trim(p_response),actor) returning id into result;
  update public.assessments set status='SUBMITTED',updated_at=now() where id=p_assessment;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(actor,'CANDIDATE','ASSESSMENT_SUBMITTED','assessment',p_assessment::text,jsonb_build_object('submission_id',result));
  return result;
end $$;
revoke all on function public.submit_assessment_response(uuid,text) from public,anon;
grant execute on function public.submit_assessment_response(uuid,text) to authenticated;

create function public.request_candidate_evidence(p_application uuid,p_requirement uuid,p_text text,p_due timestamptz default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid;
begin
  if not public.can_review_application(p_application) or not public.requirement_in_application(p_application,p_requirement) then
    raise exception 'Application outside HR scope' using errcode='42501';
  end if;
  if length(trim(coalesce(p_text,''))) not between 10 and 2000 or (p_due is not null and p_due<=now()) then
    raise exception 'Valid request and future deadline required';
  end if;
  insert into public.evidence_requests(application_id,requirement_id,request_text,due_at,requested_by)
    values(p_application,p_requirement,trim(p_text),p_due,actor) returning id into result;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'EVIDENCE_REQUESTED','evidence_request',result::text,jsonb_build_object('application_id',p_application));
  return result;
end $$;
revoke all on function public.request_candidate_evidence(uuid,uuid,text,timestamptz) from public,anon;
grant execute on function public.request_candidate_evidence(uuid,uuid,text,timestamptz) to authenticated;

create function public.assign_candidate_assessment(p_application uuid,p_requirement uuid,p_instructions text,p_due timestamptz default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid;
begin
  if not public.can_review_application(p_application) or not public.requirement_in_application(p_application,p_requirement) then
    raise exception 'Application outside HR scope' using errcode='42501';
  end if;
  if length(trim(coalesce(p_instructions,''))) not between 20 and 6000 or (p_due is not null and p_due<=now()) then
    raise exception 'Valid assessment instructions and future deadline required';
  end if;
  insert into public.assessments(application_id,requirement_id,instructions,due_at,assigned_by)
    values(p_application,p_requirement,trim(p_instructions),p_due,actor) returning id into result;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'ASSESSMENT_ASSIGNED','assessment',result::text,jsonb_build_object('application_id',p_application));
  return result;
end $$;
revoke all on function public.assign_candidate_assessment(uuid,uuid,text,timestamptz) from public,anon;
grant execute on function public.assign_candidate_assessment(uuid,uuid,text,timestamptz) to authenticated;

create function public.verify_candidate_evidence(p_evidence uuid,p_status text,p_rationale text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); target public.candidate_evidence%rowtype;
begin
  select * into target from public.candidate_evidence where id=p_evidence for update;
  if target.id is null or not public.can_review_application(target.application_id) then
    raise exception 'Evidence outside HR scope' using errcode='42501';
  end if;
  if p_status not in ('VERIFIED','REJECTED') or length(trim(coalesce(p_rationale,''))) not between 20 and 2000 then
    raise exception 'Verification outcome and rationale required';
  end if;
  update public.candidate_evidence set status=p_status,
    verified_by=case when p_status='VERIFIED' then actor else null end,
    verified_at=case when p_status='VERIFIED' then now() else null end,
    updated_at=now() where id=p_evidence;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'CANDIDATE_EVIDENCE_REVIEWED','candidate_evidence',p_evidence::text,
      jsonb_build_object('status',p_status,'rationale',trim(p_rationale)));
end $$;
revoke all on function public.verify_candidate_evidence(uuid,text,text) from public,anon;
grant execute on function public.verify_candidate_evidence(uuid,text,text) to authenticated;

create function public.review_candidate_challenge(p_challenge uuid,p_status text,p_resolution text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); target public.candidate_challenges%rowtype;
begin
  select * into target from public.candidate_challenges where id=p_challenge and status='OPEN' for update;
  if target.id is null or not public.can_review_application(target.application_id) then
    raise exception 'Open challenge outside HR scope' using errcode='42501';
  end if;
  if p_status not in ('ACCEPTED','DECLINED') or length(trim(coalesce(p_resolution,''))) not between 20 and 4000 then
    raise exception 'Challenge conclusion and explanation required';
  end if;
  update public.candidate_challenges set status=p_status,resolution=trim(p_resolution),
    reviewed_by=actor,reviewed_at=now(),updated_at=now() where id=p_challenge;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'CANDIDATE_CHALLENGE_REVIEWED','candidate_challenge',p_challenge::text,
      jsonb_build_object('status',p_status));
end $$;
revoke all on function public.review_candidate_challenge(uuid,text,text) from public,anon;
grant execute on function public.review_candidate_challenge(uuid,text,text) to authenticated;

create function public.evaluate_assessment(p_submission uuid,p_outcome text,p_rationale text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); application_id uuid; assessment_id uuid; result uuid;
begin
  select a.application_id,a.id into application_id,assessment_id
    from public.assessment_submissions s join public.assessments a on a.id=s.assessment_id
    where s.id=p_submission for update of a;
  if application_id is null or not public.can_review_application(application_id) then
    raise exception 'Assessment outside HR scope' using errcode='42501';
  end if;
  if p_outcome not in ('SUPPORTED','PARTIAL','UNVERIFIED','CONTRADICTORY')
    or length(trim(coalesce(p_rationale,''))) not between 20 and 4000 then
    raise exception 'Assessment outcome and evidence rationale required';
  end if;
  insert into public.assessment_evaluations(submission_id,outcome,evidence_rationale,reviewed_by)
    values(p_submission,p_outcome,trim(p_rationale),actor)
    on conflict(submission_id) do update set outcome=excluded.outcome,
      evidence_rationale=excluded.evidence_rationale,reviewed_by=actor,updated_at=now()
    returning id into result;
  update public.assessments set status='REVIEWED',updated_at=now() where id=assessment_id;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'ASSESSMENT_EVALUATED','assessment_evaluation',result::text,
      jsonb_build_object('submission_id',p_submission,'outcome',p_outcome));
  return result;
end $$;
revoke all on function public.evaluate_assessment(uuid,text,text) from public,anon;
grant execute on function public.evaluate_assessment(uuid,text,text) to authenticated;
