-- PostgREST supplies the role through request.jwt.claims. auth.role() reads
-- both current and legacy claim formats; the legacy GUC alone is empty here.
create or replace function public.finish_evidence_ai_run(p_run uuid,p_actor uuid,p_output jsonb,p_error text)
returns void language plpgsql security definer set search_path='' as $$
declare entry public.ai_analysis_runs;
begin
  if (select auth.role()) is distinct from 'service_role' then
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
    values(p_actor,'USER',case when p_output is null then 'EVIDENCE_AI_RUN_FAILED' else 'EVIDENCE_AI_DRAFT_CREATED' end,
      'ai_analysis_run',p_run::text,jsonb_build_object('service',entry.service,'application_id',entry.application_id));
end $$;
revoke all on function public.finish_evidence_ai_run(uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.finish_evidence_ai_run(uuid,uuid,jsonb,text) to service_role;

create or replace function public.save_hr_interview_plan(p_application uuid,p_actor uuid,p_focus jsonb,
  p_limitations text,p_model text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if (select auth.role()) is distinct from 'service_role'
    or not exists(select 1 from public.applications a
      join public.vacancy_hr_managers assignment on assignment.vacancy_id=a.vacancy_id
      join public.staff_profiles staff on staff.user_id=assignment.hr_user_id
      where a.id=p_application and assignment.hr_user_id=p_actor
        and staff.is_active and staff.role='HR_MANAGER')
    or jsonb_typeof(p_focus)<>'array' or jsonb_array_length(p_focus) not between 1 and 8
    or length(btrim(coalesce(p_limitations,''))) not between 5 and 1000
    or length(coalesce(p_model,'')) not between 3 and 120 then
    raise exception 'Trusted, scoped interview plan required' using errcode='42501';
  end if;
  if exists(select 1 from jsonb_array_elements(p_focus) item
    where not exists(select 1 from public.job_requirements r join public.applications a
      on a.vacancy_id=r.vacancy_id where a.id=p_application and r.id=(item->>'requirement_id')::uuid)) then
    raise exception 'Plan requirement outside application' using errcode='42501';
  end if;
  insert into public.hr_interview_plans(application_id,requested_by,focus,limitations,model)
    values(p_application,p_actor,p_focus,btrim(p_limitations),p_model) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(p_actor,'USER','HR_INTERVIEW_PLAN_DRAFT_CREATED','hr_interview_plan',result::text,
      jsonb_build_object('application_id',p_application));
  return result;
end $$;
revoke all on function public.save_hr_interview_plan(uuid,uuid,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.save_hr_interview_plan(uuid,uuid,jsonb,text,text) to service_role;
