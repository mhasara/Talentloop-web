-- Candidate identity is a verified Supabase Auth user, separate from staff_profiles.
alter table public.candidates add column auth_user_id uuid unique references auth.users(id) on delete set null;
create index candidates_auth_user_lookup on public.candidates(auth_user_id) where auth_user_id is not null;

create function public.current_actor_role() returns text
language sql stable security definer set search_path='' as $$
  select case
    when exists(select 1 from public.staff_profiles s where s.user_id=auth.uid() and s.is_active and s.role='SUPER_ADMIN') then 'ADMIN'
    when exists(select 1 from public.staff_profiles s where s.user_id=auth.uid() and s.is_active and s.role='HR_MANAGER') then 'HR'
    when exists(select 1 from public.candidates c where c.auth_user_id=auth.uid() and c.privacy_status='ACTIVE') then 'CANDIDATE'
    else null end
$$;
revoke all on function public.current_actor_role() from public,anon;
grant execute on function public.current_actor_role() to authenticated;

-- Job ownership is explicit; HR no longer inherits every recruitment case.
create table public.vacancy_hr_managers (
  vacancy_id uuid not null references public.vacancies(id) on delete cascade,
  hr_user_id uuid not null references public.staff_profiles(user_id),
  assigned_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  primary key(vacancy_id, hr_user_id)
);
create index vacancy_hr_managers_hr on public.vacancy_hr_managers(hr_user_id,vacancy_id);
insert into public.vacancy_hr_managers(vacancy_id,hr_user_id,assigned_by)
select vacancy.id,vacancy.created_by,vacancy.created_by from public.vacancies vacancy
join public.staff_profiles profile on profile.user_id=vacancy.created_by
where profile.is_active and profile.role='HR_MANAGER'
on conflict do nothing;
alter table public.vacancy_hr_managers enable row level security;
revoke all on public.vacancy_hr_managers from anon,authenticated;
grant select on public.vacancy_hr_managers to authenticated;
create policy "hr reads own job assignments" on public.vacancy_hr_managers for select to authenticated
using (hr_user_id=auth.uid() and public.current_staff_role()='HR_MANAGER');

create function public.can_manage_vacancy(p_vacancy uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.staff_profiles profile
    join public.vacancy_hr_managers assignment on assignment.hr_user_id=profile.user_id
    where profile.user_id=auth.uid() and profile.is_active and profile.role='HR_MANAGER'
      and assignment.vacancy_id=p_vacancy)
$$;
revoke all on function public.can_manage_vacancy(uuid) from public,anon;
grant execute on function public.can_manage_vacancy(uuid) to authenticated;

create function public.can_review_application(p_application uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.applications application
    where application.id=p_application and public.can_manage_vacancy(application.vacancy_id))
$$;
revoke all on function public.can_review_application(uuid) from public,anon;
grant execute on function public.can_review_application(uuid) to authenticated;

create function public.is_candidate_owner(p_candidate uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.candidates c where c.id=p_candidate and c.auth_user_id=auth.uid()
    and c.privacy_status='ACTIVE')
$$;
revoke all on function public.is_candidate_owner(uuid) from public,anon;
grant execute on function public.is_candidate_owner(uuid) to authenticated;

create function public.can_read_candidate(p_candidate uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select public.is_candidate_owner(p_candidate) or exists(select 1 from public.applications a
    where a.candidate_id=p_candidate and public.can_manage_vacancy(a.vacancy_id))
$$;
revoke all on function public.can_read_candidate(uuid) from public,anon;
grant execute on function public.can_read_candidate(uuid) to authenticated;

create function public.assign_hr_vacancy(p_vacancy uuid,p_hr uuid) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if public.current_staff_role() is distinct from 'SUPER_ADMIN' then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if not exists(select 1 from public.staff_profiles where user_id=p_hr and is_active and role='HR_MANAGER')
    or not exists(select 1 from public.vacancies where id=p_vacancy) then
    raise exception 'Active HR and vacancy required';
  end if;
  insert into public.vacancy_hr_managers(vacancy_id,hr_user_id,assigned_by)
    values(p_vacancy,p_hr,actor) on conflict do nothing;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'HR_VACANCY_ASSIGNED','vacancy',p_vacancy::text,jsonb_build_object('hr_user_id',p_hr));
end $$;
revoke all on function public.assign_hr_vacancy(uuid,uuid) from public,anon;
grant execute on function public.assign_hr_vacancy(uuid,uuid) to authenticated;

create function public.assign_new_hr_vacancy() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.staff_profiles where user_id=new.created_by and is_active and role='HR_MANAGER') then
    insert into public.vacancy_hr_managers(vacancy_id,hr_user_id,assigned_by)
      values(new.id,new.created_by,new.created_by) on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.assign_new_hr_vacancy() from public;
create trigger assign_new_hr_vacancy after insert on public.vacancies
for each row execute function public.assign_new_hr_vacancy();

-- Remove broad and legacy staff visibility. Candidate rows are visible only to
-- their linked Auth user or HR assigned to a vacancy they applied for.
drop policy if exists "staff vacancy visibility" on public.vacancies;
drop policy if exists "authorized candidate visibility" on public.candidates;
drop policy if exists "authorized application visibility" on public.applications;
drop policy if exists "hr recruiter history" on public.application_stage_history;
drop policy if exists "hr recruiter documents" on public.candidate_documents;
drop policy if exists "hr recruiter notes" on public.recruiter_notes;
drop policy if exists "hr recruiter findings" on public.application_ai_findings;
drop policy if exists "hr recruiter offers" on public.offers;
drop policy if exists "authorized staff read application events" on public.application_events;
drop policy if exists "authorized staff read interviews" on public.interviews;
drop policy if exists "interviewer reads own scorecards" on public.interview_scorecards;
drop policy if exists "HR reads application reviews" on public.hr_application_reviews;
drop policy if exists "hr hiring visibility" on public.hiring_requests;
drop policy if exists "hr recruiter candidate visibility" on public.candidates;
drop policy if exists "hr recruiter applications" on public.applications;

create policy "assigned hr reads vacancies" on public.vacancies for select to authenticated
using (public.can_manage_vacancy(id));
create policy "candidates read open vacancies" on public.vacancies for select to authenticated
using (public.current_actor_role()='CANDIDATE' and status='OPEN' and application_deadline>=current_date);
create policy "assigned hr reads hiring requests" on public.hiring_requests for select to authenticated
using ((submitted_by=auth.uid() and public.current_staff_role()='HR_MANAGER')
  or exists(select 1 from public.vacancies vacancy where vacancy.hiring_request_id=id
    and public.can_manage_vacancy(vacancy.id)));
create policy "candidate or assigned hr reads candidate" on public.candidates for select to authenticated
using (public.can_read_candidate(id));
create policy "candidate or assigned hr reads application" on public.applications for select to authenticated
using (public.is_candidate_owner(candidate_id) or public.can_manage_vacancy(vacancy_id));
create policy "assigned hr reads application history" on public.application_stage_history for select to authenticated
using (public.can_review_application(application_id));
create policy "candidate or assigned hr reads document metadata" on public.candidate_documents for select to authenticated
using (public.is_candidate_owner(candidate_id)
  or (application_id is not null and public.can_review_application(application_id)));
create policy "assigned hr reads internal notes" on public.recruiter_notes for select to authenticated
using (public.can_review_application(application_id));
create policy "assigned hr reads ai findings" on public.application_ai_findings for select to authenticated
using (public.can_review_application(application_id));
create policy "assigned hr reads offers" on public.offers for select to authenticated
using (public.can_review_application(application_id));
create policy "assigned hr reads application events" on public.application_events for select to authenticated
using (public.can_review_application(application_id));
create policy "assigned hr reads interviews" on public.interviews for select to authenticated
using (public.can_review_application(application_id));
create policy "assigned hr reads interview scorecards" on public.interview_scorecards for select to authenticated
using (exists(select 1 from public.interviews i where i.id=interview_id and public.can_review_application(i.application_id)));
create policy "assigned hr reads hr reviews" on public.hr_application_reviews for select to authenticated
using (public.can_review_application(application_id));

-- Public reference plus email is not authentication. Candidate access now uses Auth.
revoke all on function public.lookup_candidate_journey(text,text) from public,anon,authenticated;

-- candidate-private is private and has no browser Storage policies. Files are
-- read and written through trusted functions after checking candidate or HR
-- ownership against candidate_documents. The linked migration role does not
-- own storage.objects, so do not attempt to alter that system table here.

-- Retire RPCs for roles outside the three-role model.
revoke execute on function public.add_recruiter_note(uuid,text) from authenticated;
revoke execute on function public.assign_application_recruiter(uuid,uuid,text) from authenticated;
revoke execute on function public.submit_hiring_manager_review(uuid,text,text) from authenticated;
revoke execute on function public.hr_ats_dashboard_summary() from authenticated;

create or replace function public.move_application(p_application uuid,p_stage public.application_stage,p_rationale text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); previous public.application_stage;
begin
  if not public.can_review_application(p_application) then
    raise exception 'Application outside HR scope' using errcode='42501';
  end if;
  if length(trim(coalesce(p_rationale,''))) not between 10 and 2000 then
    raise exception 'Stage rationale required';
  end if;
  select stage into previous from public.applications where id=p_application for update;
  if previous is null or previous in ('HIRED','REJECTED','WITHDRAWN') or p_stage=previous then
    raise exception 'Active application required';
  end if;
  if not ((previous='APPLIED' and p_stage in ('SCREENING','SHORTLISTED','REJECTED'))
    or (previous='SCREENING' and p_stage in ('SHORTLISTED','REJECTED'))
    or (previous='SHORTLISTED' and p_stage in ('INTERVIEW','FINAL_REVIEW','REJECTED'))
    or (previous='INTERVIEW' and p_stage in ('FINAL_REVIEW','REJECTED'))
    or (previous='FINAL_REVIEW' and p_stage in ('OFFER','REJECTED'))
    or (previous='OFFER' and p_stage in ('HIRED','REJECTED'))
    or (previous='FINAL_REVIEW' and p_stage='HIRED')) then
    raise exception 'Invalid application transition';
  end if;
  update public.applications set stage=p_stage,updated_at=now() where id=p_application;
  insert into public.application_stage_history(application_id,from_stage,to_stage,rationale,changed_by)
    values(p_application,previous,p_stage,trim(p_rationale),actor);
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'APPLICATION_STAGE_CHANGED','application',p_application::text,jsonb_build_object('from',previous,'to',p_stage));
end $$;

create or replace function public.save_hr_application_review(p_application uuid,p_score integer,p_recommendation text,p_evidence text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid; current_stage public.application_stage;
begin
  if not public.can_review_application(p_application) then
    raise exception 'Application outside HR scope' using errcode='42501';
  end if;
  if p_score not between 1 and 5 or p_recommendation not in ('PROCEED','HOLD','DECLINE')
    or length(trim(coalesce(p_evidence,''))) not between 20 and 4000 then
    raise exception 'Complete human assessment and evidence are required';
  end if;
  select stage into current_stage from public.applications where id=p_application for update;
  if current_stage in ('HIRED','REJECTED','WITHDRAWN') then raise exception 'Active application required'; end if;
  insert into public.hr_application_reviews(application_id,assessment_score,recommendation,evidence,reviewed_by)
    values(p_application,p_score,p_recommendation,trim(p_evidence),actor)
    on conflict(application_id) do update set assessment_score=excluded.assessment_score,
      recommendation=excluded.recommendation,evidence=excluded.evidence,reviewed_by=actor,
      reviewed_at=now(),updated_at=now() returning id into result;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'HR_APPLICATION_REVIEW_SAVED','application',p_application::text,
      jsonb_build_object('review_id',result,'recommendation',p_recommendation));
  return result;
end $$;

create or replace function public.schedule_interview(p_application uuid,p_interviewer uuid,p_scheduled_at timestamptz,p_duration integer,p_meeting_url text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid; previous public.application_stage;
begin
  if not public.can_review_application(p_application) then raise exception 'Application outside HR scope' using errcode='42501'; end if;
  if p_interviewer<>actor or p_scheduled_at<=now() or p_duration not between 15 and 240
    or (nullif(trim(coalesce(p_meeting_url,'')),'') is not null and trim(p_meeting_url)!~'^https://') then
    raise exception 'Valid HR interviewer, future time and duration required';
  end if;
  select stage into previous from public.applications where id=p_application for update;
  if previous in ('HIRED','REJECTED','WITHDRAWN') then raise exception 'Active application required'; end if;
  insert into public.interviews(application_id,interviewer_id,scheduled_by,scheduled_at,duration_minutes,meeting_url)
    values(p_application,actor,actor,p_scheduled_at,p_duration,nullif(trim(coalesce(p_meeting_url,'')),'')) returning id into result;
  if previous<>'INTERVIEW' then
    update public.applications set stage='INTERVIEW',updated_at=now() where id=p_application;
    insert into public.application_stage_history(application_id,from_stage,to_stage,rationale,changed_by)
      values(p_application,previous,'INTERVIEW','Human HR interview scheduled.',actor);
  end if;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'INTERVIEW_SCHEDULED','interview',result::text,jsonb_build_object('application_id',p_application));
  return result;
end $$;

create or replace function public.submit_interview_scorecard(p_interview uuid,p_score integer,p_recommendation text,p_strengths text,p_concerns text,p_notes text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid; application_id uuid;
begin
  select i.application_id into application_id from public.interviews i
    where i.id=p_interview and i.interviewer_id=actor and i.status='SCHEDULED' for update;
  if application_id is null or not public.can_review_application(application_id) then
    raise exception 'Assigned HR interview required' using errcode='42501';
  end if;
  if p_score not between 1 and 5 or p_recommendation not in ('STRONG_YES','YES','MIXED','NO','STRONG_NO')
    or length(trim(coalesce(p_strengths,''))) not between 5 and 4000
    or length(trim(coalesce(p_concerns,''))) not between 5 and 4000
    or length(trim(coalesce(p_notes,''))) not between 10 and 6000 then
    raise exception 'Complete human interview evidence required';
  end if;
  insert into public.interview_scorecards(interview_id,interviewer_id,overall_score,recommendation,strengths,concerns,notes)
    values(p_interview,actor,p_score,p_recommendation,trim(p_strengths),trim(p_concerns),trim(p_notes)) returning id into result;
  update public.interviews set status='COMPLETED',updated_at=now() where id=p_interview;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'INTERVIEW_SCORECARD_SUBMITTED','interview_scorecard',result::text,jsonb_build_object('interview_id',p_interview));
  return result;
end $$;

revoke execute on function public.list_recruitment_assignees(text) from authenticated;

create or replace function public.change_vacancy_status(p_vacancy uuid,p_status public.vacancy_status)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if not public.can_manage_vacancy(p_vacancy) then raise exception 'Vacancy outside HR scope' using errcode='42501'; end if;
  if p_status not in ('OPEN','PAUSED','CLOSED') then raise exception 'Invalid vacancy status'; end if;
  update public.vacancies set status=p_status,
    published_at=case when p_status='OPEN' then coalesce(published_at,now()) else published_at end,
    closed_at=case when p_status='CLOSED' then coalesce(closed_at,now()) else null end,
    updated_at=now() where id=p_vacancy;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'VACANCY_STATUS_CHANGED','vacancy',p_vacancy::text,jsonb_build_object('status',p_status));
end $$;

create or replace function public.save_hiring_request(p_id uuid,p_title text,p_department text,p_manager uuid,p_justification text,p_positions integer,p_deadline date,p_workflow uuid,p_scorecard uuid,p_submit boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid;
begin
  if public.current_staff_role() is distinct from 'HR_MANAGER' or p_manager is distinct from actor then
    raise exception 'Active HR ownership required' using errcode='42501';
  end if;
  if length(trim(coalesce(p_title,''))) not between 3 and 160
    or length(trim(coalesce(p_department,''))) not between 2 and 120
    or length(trim(coalesce(p_justification,''))) not between 20 and 5000
    or p_positions not between 1 and 999 or p_deadline<current_date then
    raise exception 'Invalid hiring request';
  end if;
  if p_workflow is not null and not exists(select 1 from public.admin_configuration where id=p_workflow and kind='workflow' and not archived) then
    raise exception 'Active workflow required';
  end if;
  if p_scorecard is not null and not exists(select 1 from public.admin_configuration where id=p_scorecard and kind='interview' and not archived) then
    raise exception 'Active interview template required';
  end if;
  if p_id is null then
    insert into public.hiring_requests(title,department,hiring_manager_id,justification,positions,application_deadline,workflow_template_id,scorecard_template_id,status,submitted_by)
      values(trim(p_title),trim(p_department),actor,trim(p_justification),p_positions,p_deadline,p_workflow,p_scorecard,
        case when p_submit then 'PENDING_APPROVAL' else 'DRAFT' end,actor) returning id into result;
  else
    update public.hiring_requests set title=trim(p_title),department=trim(p_department),
      justification=trim(p_justification),positions=p_positions,application_deadline=p_deadline,
      workflow_template_id=p_workflow,scorecard_template_id=p_scorecard,
      status=case when p_submit then 'PENDING_APPROVAL' else status end,updated_at=now()
      where id=p_id and status='DRAFT' and submitted_by=actor returning id into result;
    if result is null then raise exception 'Owned editable hiring request not found' using errcode='42501'; end if;
  end if;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id)
    values(actor,'HIRING_REQUEST_SAVED','hiring_request',result::text);
  return result;
end $$;

create or replace function public.decide_hiring_request(p_id uuid,p_decision public.hiring_request_status,p_rationale text)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid();
begin
  if public.current_staff_role() is distinct from 'HR_MANAGER' then raise exception 'Active HR access required' using errcode='42501'; end if;
  if p_decision not in ('APPROVED','REJECTED') or length(trim(coalesce(p_rationale,''))) not between 20 and 3000 then
    raise exception 'Decision and rationale required';
  end if;
  update public.hiring_requests set status=p_decision,approved_by=actor,decided_at=now(),
    decision_rationale=trim(p_rationale),updated_at=now()
    where id=p_id and status='PENDING_APPROVAL' and submitted_by=actor;
  if not found then raise exception 'Owned pending request not found' using errcode='42501'; end if;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'HIRING_REQUEST_DECIDED','hiring_request',p_id::text,jsonb_build_object('decision',p_decision));
end $$;

create or replace function public.save_vacancy(p_id uuid,p_request uuid,p_title text,p_department text,p_location text,p_type text,p_description text,p_requirements jsonb,p_skills jsonb,p_deadline date,p_recruiter uuid,p_status public.vacancy_status)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid; ref text;
begin
  if public.current_staff_role() is distinct from 'HR_MANAGER' then raise exception 'Active HR access required' using errcode='42501'; end if;
  if not exists(select 1 from public.hiring_requests where id=p_request and status='APPROVED'
      and (p_id is not null or submitted_by=actor))
    or length(trim(coalesce(p_title,''))) not between 3 and 160
    or length(trim(coalesce(p_department,''))) not between 2 and 120
    or length(trim(coalesce(p_location,''))) not between 2 and 160
    or length(trim(coalesce(p_description,''))) not between 50 and 12000
    or jsonb_typeof(p_requirements)<>'array' or jsonb_typeof(p_skills)<>'array'
    or p_deadline<current_date or p_type not in ('FULL_TIME','PART_TIME','CONTRACT','INTERN')
    or p_recruiter is not null then raise exception 'Invalid or unowned vacancy request' using errcode='42501'; end if;
  if p_id is null then
    ref:='VAC-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
    insert into public.vacancies(hiring_request_id,reference,title,department,location,employment_type,description,
      requirements,required_skills,application_deadline,recruiter_id,status,published_at,created_by)
      values(p_request,ref,trim(p_title),trim(p_department),trim(p_location),p_type,trim(p_description),
        p_requirements,p_skills,p_deadline,null,p_status,case when p_status='OPEN' then now() end,actor)
      returning id into result;
  else
    if not public.can_manage_vacancy(p_id) then raise exception 'Vacancy outside HR scope' using errcode='42501'; end if;
    update public.vacancies set title=trim(p_title),department=trim(p_department),location=trim(p_location),
      employment_type=p_type,description=trim(p_description),requirements=p_requirements,required_skills=p_skills,
      application_deadline=p_deadline,recruiter_id=null,status=p_status,
      published_at=case when p_status='OPEN' then coalesce(published_at,now()) else published_at end,
      closed_at=case when p_status='CLOSED' then now() else null end,updated_at=now()
      where id=p_id and hiring_request_id=p_request returning id into result;
    if result is null then raise exception 'Owned vacancy not found' using errcode='42501'; end if;
  end if;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id)
    values(actor,'VACANCY_SAVED','vacancy',result::text);
  return result;
end $$;

-- Legacy global aggregate functions predate vacancy ownership.
revoke execute on function public.hr_dashboard_summary() from authenticated;
