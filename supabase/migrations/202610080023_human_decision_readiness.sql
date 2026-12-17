-- Deterministic process readiness. AI drafts never decide readiness or employment outcomes.
create table public.decision_readiness_checks (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  status text not null check (status in ('READY','NEEDS_REVIEW','BLOCKED')),
  critical_requirements_reviewed boolean not null,
  high_requirements_reviewed boolean not null,
  open_challenges_count integer not null,
  open_checkpoint_count integer not null,
  pending_evidence_count integer not null,
  pending_assessment_review_count integer not null,
  unreviewed_contradiction_count integer not null,
  required_interview_complete boolean not null,
  mandatory_eligibility_confirmed boolean not null,
  override_allowed boolean not null default false,
  issues_json jsonb not null check (jsonb_typeof(issues_json)='array'),
  created_at timestamptz not null default now(),
  created_by uuid not null references public.staff_profiles(user_id),
  resolved_at timestamptz
);
create index decision_readiness_checks_application on public.decision_readiness_checks(application_id,created_at desc,id);
alter table public.decision_readiness_checks enable row level security;
revoke all on public.decision_readiness_checks from anon,authenticated;
grant select on public.decision_readiness_checks to authenticated;
create policy "scoped HR reads decision readiness" on public.decision_readiness_checks
  for select to authenticated using (public.can_review_application(application_id));

create table public.decision_readiness_overrides (
  id uuid primary key default gen_random_uuid(),
  readiness_check_id uuid not null references public.decision_readiness_checks(id) on delete restrict,
  hr_user_id uuid not null references public.staff_profiles(user_id),
  reason text not null check (length(btrim(reason)) between 20 and 2000),
  created_at timestamptz not null default now()
);
create index decision_readiness_overrides_check on public.decision_readiness_overrides(readiness_check_id,created_at desc);
alter table public.decision_readiness_overrides enable row level security;
revoke all on public.decision_readiness_overrides from anon,authenticated;
grant select on public.decision_readiness_overrides to authenticated;
create policy "scoped HR reads readiness overrides" on public.decision_readiness_overrides
  for select to authenticated using (exists (
    select 1 from public.decision_readiness_checks c
    where c.id=readiness_check_id and public.can_review_application(c.application_id)));

-- Add one explicit organization policy switch to the existing validated system settings.
update public.admin_form_schemas
set definition=jsonb_set(definition,'{fields}',(definition->'fields') ||
  jsonb_build_array(jsonb_build_object('key','decision_readiness_override_allowed',
    'label','Permit HR to override needs-review readiness','type','boolean','default',false)))
where kind='system' and not (definition->'fields' @> '[{"key":"decision_readiness_override_allowed"}]'::jsonb);
update public.admin_configuration
set settings=settings || '{"decision_readiness_override_allowed":false}'::jsonb
where kind='system' and not (settings ? 'decision_readiness_override_allowed');

create function public.compute_human_decision_readiness(p_application uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  app public.applications%rowtype;
  critical_missing integer:=0; high_missing integer:=0; challenge_count integer:=0;
  checkpoint_count integer:=0; evidence_count integer:=0; request_count integer:=0;
  assessment_count integer:=0; pending_assessment_count integer:=0;
  contradiction_count integer:=0; eligibility_count integer:=0;
  interview_required boolean:=false; interview_complete boolean:=false;
  issues jsonb:='[]'::jsonb; result_status text:='READY';
begin
  if not public.can_review_application(p_application) then
    raise exception 'Application outside HR scope' using errcode='42501';
  end if;
  select * into app from public.applications where id=p_application;
  if app.id is null then raise exception 'Application unavailable' using errcode='42501'; end if;

  with requirements as (
    select r.id,r.importance,r.category,r.priority,e.status,e.source,e.created_at evaluated_at
    from public.job_requirements r
    left join lateral (
      select status,source,created_at from public.requirement_evaluations e
      where e.application_id=p_application and e.job_requirement_id=r.id
      order by e.analysis_version desc,e.id desc limit 1
    ) e on true
    where r.vacancy_id=app.vacancy_id and r.is_active
  ), reviewed as (
    select r.*,
      (coalesce(r.source='HR',false) or exists(select 1 from public.assessments a
        where a.application_id=p_application and a.requirement_id=r.id and a.status='REVIEWED'
          and a.updated_at>=coalesce(r.evaluated_at,'epoch'::timestamptz))
        or exists(select 1 from public.hr_interview_evidence i
          where i.application_id=p_application and i.requirement_id=r.id
            and i.created_at>=coalesce(r.evaluated_at,'epoch'::timestamptz))
        or exists(select 1 from public.candidate_evidence ce
          where ce.application_id=p_application and ce.requirement_id=r.id
            and ce.status='VERIFIED' and ce.verified_by is not null
            and ce.verified_at>=coalesce(r.evaluated_at,'epoch'::timestamptz))) human_reviewed
    from requirements r
  )
  select
    count(*) filter (where importance='CRITICAL' and not coalesce(human_reviewed,false)),
    count(*) filter (where importance='HIGH' and not coalesce(human_reviewed,false)),
    count(*) filter (where status='CONTRADICTORY' and not coalesce(human_reviewed,false)),
    count(*) filter (where priority='REQUIRED' and category in ('LICENSING','WORK_AUTHORIZATION','LEGAL','COMPLIANCE')
      and (status='VERIFIED' and source='HR') is not true)
  into critical_missing,high_missing,contradiction_count,eligibility_count from reviewed;

  select count(*) into challenge_count from public.candidate_challenges
    where application_id=p_application and status='OPEN';
  select count(*) into checkpoint_count from public.ai_decision_checkpoints
    where application_id=p_application and status in ('OPEN','VIEWED','RESPONDED','UNDER_REVIEW');
  select count(*) into evidence_count from public.candidate_evidence
    where application_id=p_application and status='UNVERIFIED';
  select count(*) into request_count from public.evidence_requests
    where application_id=p_application and status in ('OPEN','SUBMITTED','RESPONDED','UNDER_REVIEW');
  select count(*) into assessment_count from public.assessments
    where application_id=p_application and status='SUBMITTED';
  select count(*) into pending_assessment_count from public.assessments
    where application_id=p_application and status='ASSIGNED';
  interview_required := app.stage='INTERVIEW'
    or exists(select 1 from public.interviews where application_id=p_application and status<>'CANCELLED')
    or exists(select 1 from public.job_requirements where vacancy_id=app.vacancy_id
      and is_active and importance in ('CRITICAL','HIGH') and resolution_strategy='INTERVIEW');
  interview_complete := not interview_required or (
    exists(select 1 from public.interviews where application_id=p_application and status='COMPLETED')
    and (exists(select 1 from public.hr_interview_evidence where application_id=p_application)
      or exists(select 1 from public.interview_scorecards s join public.interviews i on i.id=s.interview_id
        where i.application_id=p_application and i.status='COMPLETED')));

  if eligibility_count>0 then
    issues:=issues || jsonb_build_array(jsonb_build_object('code','MANDATORY_ELIGIBILITY','label',
      'Mandatory eligibility needs verified HR confirmation','tab','Requirements','count',eligibility_count,'level','BLOCKED'));
  end if;
  if critical_missing>0 then
    issues:=issues || jsonb_build_array(jsonb_build_object('code','CRITICAL_REVIEW','label',
      'Critical requirements need human review','tab','Requirements','count',critical_missing,'level','NEEDS_REVIEW'));
  end if;
  if high_missing>0 then
    issues:=issues || jsonb_build_array(jsonb_build_object('code','HIGH_REVIEW','label',
      'High importance requirements remain unacknowledged','tab','Evidence','count',high_missing,'level','NEEDS_REVIEW'));
  end if;
  if challenge_count>0 then
    issues:=issues || jsonb_build_array(jsonb_build_object('code','OPEN_CHALLENGE','label',
      'Candidate challenges await HR review','tab','Challenges','count',challenge_count,'level','NEEDS_REVIEW'));
  end if;
  if checkpoint_count>0 then
    issues:=issues || jsonb_build_array(jsonb_build_object('code','OPEN_CHECKPOINT','label',
      'Candidate Decision Checkpoints remain open','tab','Overview','count',checkpoint_count,'level','NEEDS_REVIEW'));
  end if;
  if evidence_count>0 then
    issues:=issues || jsonb_build_array(jsonb_build_object('code','PENDING_EVIDENCE','label',
      'Submitted evidence needs verification','tab','Evidence','count',evidence_count,'level','NEEDS_REVIEW'));
  end if;
  if request_count>0 then
    issues:=issues || jsonb_build_array(jsonb_build_object('code','PENDING_REQUEST','label',
      'Evidence requests or candidate responses remain open','tab','Requests','count',request_count,'level','NEEDS_REVIEW'));
  end if;
  if assessment_count+pending_assessment_count>0 then
    issues:=issues || jsonb_build_array(jsonb_build_object('code','PENDING_ASSESSMENT','label',
      'Assessments await submission or HR review','tab','Assessments','count',assessment_count+pending_assessment_count,'level','NEEDS_REVIEW'));
  end if;
  if contradiction_count>0 then
    issues:=issues || jsonb_build_array(jsonb_build_object('code','CONTRADICTION','label',
      'Contradictory evidence needs human review','tab','Evidence','count',contradiction_count,'level','NEEDS_REVIEW'));
  end if;
  if not interview_complete then
    issues:=issues || jsonb_build_array(jsonb_build_object('code','INTERVIEW_REQUIRED','label',
      'Required human interview evidence has not been completed','tab','Interview','count',1,'level','NEEDS_REVIEW'));
  end if;
  result_status:=case when eligibility_count>0 then 'BLOCKED'
    when jsonb_array_length(issues)>0 then 'NEEDS_REVIEW' else 'READY' end;
  return jsonb_build_object('status',result_status,'issues',issues,
    'critical_requirements_reviewed',critical_missing=0,
    'high_requirements_reviewed',high_missing=0,
    'open_challenges_count',challenge_count,'open_checkpoint_count',checkpoint_count,
    'pending_evidence_count',evidence_count+request_count,
    'pending_assessment_review_count',assessment_count+pending_assessment_count,
    'unreviewed_contradiction_count',contradiction_count,
    'required_interview_complete',interview_complete,
    'mandatory_eligibility_confirmed',eligibility_count=0);
end $$;
revoke all on function public.compute_human_decision_readiness(uuid) from public,anon,authenticated;

create function public.check_human_decision_readiness(p_application uuid)
returns public.decision_readiness_checks language plpgsql security definer set search_path='' as $$
declare result public.decision_readiness_checks; snapshot jsonb; allowed boolean:=false;
begin
  snapshot:=public.compute_human_decision_readiness(p_application);
  select coalesce((settings->>'decision_readiness_override_allowed')::boolean,false)
    into allowed from public.admin_configuration where kind='system' and not archived limit 1;
  insert into public.decision_readiness_checks(application_id,status,critical_requirements_reviewed,
    high_requirements_reviewed,open_challenges_count,open_checkpoint_count,pending_evidence_count,
    pending_assessment_review_count,unreviewed_contradiction_count,required_interview_complete,
    mandatory_eligibility_confirmed,override_allowed,issues_json,created_by,resolved_at)
  values(p_application,snapshot->>'status',(snapshot->>'critical_requirements_reviewed')::boolean,
    (snapshot->>'high_requirements_reviewed')::boolean,(snapshot->>'open_challenges_count')::integer,
    (snapshot->>'open_checkpoint_count')::integer,(snapshot->>'pending_evidence_count')::integer,
    (snapshot->>'pending_assessment_review_count')::integer,(snapshot->>'unreviewed_contradiction_count')::integer,
    (snapshot->>'required_interview_complete')::boolean,(snapshot->>'mandatory_eligibility_confirmed')::boolean,
    coalesce(allowed,false),
    snapshot->'issues',auth.uid(),case when snapshot->>'status'='READY' then now() else null end)
  returning * into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
  values(auth.uid(),'USER','DECISION_READINESS_CHECKED','decision_readiness_check',result.id::text,
    jsonb_build_object('application_id',p_application,'status',result.status,'issues',result.issues_json));
  return result;
end $$;
revoke all on function public.check_human_decision_readiness(uuid) from public,anon;
grant execute on function public.check_human_decision_readiness(uuid) to authenticated;

-- Keep the original audited ledger writer private; all authenticated calls pass the new gate.
alter function public.record_hr_decision(uuid,text,text,uuid[],text,text) rename to record_hr_decision_unchecked;
revoke all on function public.record_hr_decision_unchecked(uuid,text,text,uuid[],text,text) from public,anon,authenticated;

create function public.record_hr_decision_with_readiness(p_application uuid,p_decision text,p_reason text,
  p_evidence uuid[],p_uncertainty text,p_private_notes text,p_override_reason text,
  p_candidate_feedback text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare readiness public.decision_readiness_checks; result uuid; policy_allows boolean:=false;
begin
  if not public.can_review_application(p_application) then
    raise exception 'Application outside HR scope' using errcode='42501';
  end if;
  if nullif(btrim(coalesce(p_candidate_feedback,'')),'') is not null and
    (p_decision<>'REJECT' or length(btrim(p_candidate_feedback)) not between 10 and 3000) then
    raise exception 'Candidate-visible feedback is valid only for REJECT' using errcode='22023';
  end if;
  perform 1 from public.applications where id=p_application for update;
  if p_decision in ('OFFER','REJECT') then
    readiness:=public.check_human_decision_readiness(p_application);
    if readiness.status='BLOCKED' then
      raise exception 'Decision blocked until mandatory eligibility is confirmed' using errcode='22023';
    end if;
    if readiness.status='NEEDS_REVIEW' then
      select coalesce((settings->>'decision_readiness_override_allowed')::boolean,false)
      into policy_allows from public.admin_configuration where kind='system' and not archived limit 1;
      if not coalesce(policy_allows,false) then
        raise exception 'Decision needs review; organization policy does not allow an override' using errcode='22023';
      end if;
      if length(btrim(coalesce(p_override_reason,''))) not between 20 and 2000 then
        raise exception 'A specific HR override reason is required' using errcode='22023';
      end if;
      insert into public.decision_readiness_overrides(readiness_check_id,hr_user_id,reason)
      values(readiness.id,auth.uid(),btrim(p_override_reason));
      insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
      values(auth.uid(),'USER','DECISION_READINESS_OVERRIDDEN','decision_readiness_check',readiness.id::text,
        jsonb_build_object('application_id',p_application,'reason',btrim(p_override_reason),'issues',readiness.issues_json));
    elsif nullif(btrim(coalesce(p_override_reason,'')),'') is not null then
      raise exception 'An override reason is only accepted when review is needed' using errcode='22023';
    end if;
  end if;
  result:=public.record_hr_decision_unchecked(p_application,p_decision,p_reason,p_evidence,p_uncertainty,p_private_notes);
  if p_decision='REJECT' and nullif(btrim(coalesce(p_candidate_feedback,'')),'') is not null then
    perform public.publish_candidate_growth_feedback(p_application,p_candidate_feedback);
  end if;
  return result;
end $$;
revoke all on function public.record_hr_decision_with_readiness(uuid,text,text,uuid[],text,text,text,text) from public,anon;
grant execute on function public.record_hr_decision_with_readiness(uuid,text,text,uuid[],text,text,text,text) to authenticated;

create function public.record_hr_decision(p_application uuid,p_decision text,p_reason text,
  p_evidence uuid[],p_uncertainty text,p_private_notes text default null)
returns uuid language plpgsql security definer set search_path='' as $$
begin
  return public.record_hr_decision_with_readiness(p_application,p_decision,p_reason,p_evidence,
    p_uncertainty,p_private_notes,null,null);
end $$;
revoke all on function public.record_hr_decision(uuid,text,text,uuid[],text,text) from public,anon;
grant execute on function public.record_hr_decision(uuid,text,text,uuid[],text,text) to authenticated;
