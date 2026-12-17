-- AI drafts are separate from human evaluations, assessments, interviews and decisions.
create table public.ai_analysis_runs (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  service text not null check(service in ('EVIDENCE_EXTRACTION','REQUIREMENT_EVALUATION','UNCERTAINTY_ANALYSIS','EVIDENCE_RESOLUTION_RECOMMENDATION','CHALLENGE_REANALYSIS','ASSESSMENT_GENERATION','ASSESSMENT_EVALUATION','INTERVIEW_PLANNING')),
  source_id uuid,
  requested_by uuid not null references auth.users(id),
  provider text not null default 'groq' check(provider='groq'),
  model text not null check(length(model) between 3 and 120),
  prompt_version text not null default 'evidence-v1' check(length(prompt_version) between 3 and 80),
  status text not null default 'RUNNING' check(status in ('RUNNING','NEEDS_REVIEW','FAILED')),
  output jsonb,
  safe_error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check((status='RUNNING' and completed_at is null and output is null)
    or (status='NEEDS_REVIEW' and completed_at is not null and output is not null and safe_error is null)
    or (status='FAILED' and completed_at is not null and output is null)),
  check(output is null or jsonb_typeof(output)='object')
);
create index ai_analysis_runs_application on public.ai_analysis_runs(application_id,created_at desc,id);
create index ai_analysis_runs_rate on public.ai_analysis_runs(requested_by,created_at desc);
create index ai_analysis_runs_service on public.ai_analysis_runs(application_id,service,created_at desc);
alter table public.ai_analysis_runs enable row level security;
revoke all on public.ai_analysis_runs from anon,authenticated;
grant select on public.ai_analysis_runs to authenticated;
create policy "assigned hr reads evidence ai drafts" on public.ai_analysis_runs
  for select to authenticated using(public.can_review_application(application_id));

create function public.begin_evidence_ai_run(p_application uuid,p_service text,p_source uuid,p_model text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid;
begin
  if not public.can_review_application(p_application) then
    raise exception 'Assigned HR access required' using errcode='42501';
  end if;
  if p_service not in ('EVIDENCE_EXTRACTION','REQUIREMENT_EVALUATION','UNCERTAINTY_ANALYSIS','EVIDENCE_RESOLUTION_RECOMMENDATION','CHALLENGE_REANALYSIS','ASSESSMENT_GENERATION','ASSESSMENT_EVALUATION','INTERVIEW_PLANNING')
    or length(coalesce(p_model,'')) not between 3 and 120 then raise exception 'Invalid analysis request'; end if;
  if p_service='CHALLENGE_REANALYSIS' and not exists(select 1 from public.candidate_challenges where id=p_source and application_id=p_application)
    or p_service='ASSESSMENT_EVALUATION' and not exists(select 1 from public.assessment_submissions s join public.assessments a on a.id=s.assessment_id where s.id=p_source and a.application_id=p_application)
    or p_service='EVIDENCE_EXTRACTION' and p_source is not null and not exists(select 1 from public.candidate_documents d join public.applications a on a.id=p_application where d.id=p_source and d.application_id=a.id and d.candidate_id=a.candidate_id and d.kind='CV')
    or p_service not in ('CHALLENGE_REANALYSIS','ASSESSMENT_EVALUATION','EVIDENCE_EXTRACTION') and p_source is not null
    or p_service in ('CHALLENGE_REANALYSIS','ASSESSMENT_EVALUATION') and p_source is null then
    raise exception 'Source does not belong to application' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtext(actor::text));
  if (select count(*) from public.ai_analysis_runs where requested_by=actor and created_at>now()-interval '1 hour')>=12 then
    raise exception 'AI hourly limit reached' using errcode='22023';
  end if;
  insert into public.ai_analysis_runs(application_id,service,source_id,requested_by,model)
    values(p_application,p_service,p_source,actor,p_model) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(actor,'HR','EVIDENCE_AI_RUN_STARTED','ai_analysis_run',result::text,jsonb_build_object('service',p_service,'application_id',p_application));
  return result;
end $$;
revoke all on function public.begin_evidence_ai_run(uuid,text,uuid,text) from public,anon;
grant execute on function public.begin_evidence_ai_run(uuid,text,uuid,text) to authenticated;

create function public.finish_evidence_ai_run(p_run uuid,p_actor uuid,p_output jsonb,p_error text)
returns void language plpgsql security definer set search_path='' as $$
declare entry public.ai_analysis_runs;
begin
  if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then
    raise exception 'Trusted service required' using errcode='42501';
  end if;
  select * into entry from public.ai_analysis_runs where id=p_run and requested_by=p_actor and status='RUNNING' for update;
  if not found then raise exception 'Analysis run is unavailable'; end if;
  if p_output is not null and (jsonb_typeof(p_output)<>'object' or p_output->>'human_review_required' is distinct from 'true'
    or p_output->>'service' is distinct from entry.service or p_error is not null) then raise exception 'Invalid AI output'; end if;
  if p_output is null and length(coalesce(p_error,'')) not between 3 and 160 then raise exception 'Safe error required'; end if;
  update public.ai_analysis_runs set status=case when p_output is null then 'FAILED' else 'NEEDS_REVIEW' end,
    output=p_output,safe_error=p_error,completed_at=now() where id=p_run;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(p_actor,'HR',case when p_output is null then 'EVIDENCE_AI_RUN_FAILED' else 'EVIDENCE_AI_DRAFT_CREATED' end,
      'ai_analysis_run',p_run::text,jsonb_build_object('service',entry.service,'application_id',entry.application_id));
end $$;
revoke all on function public.finish_evidence_ai_run(uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.finish_evidence_ai_run(uuid,uuid,jsonb,text) to service_role;
