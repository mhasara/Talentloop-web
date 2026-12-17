-- Legacy HR functions and policies were global; preserve only the actor's work.
drop policy if exists "hr reads approvals" on public.hr_approval_requests;
create policy "submitter reads own approval" on public.hr_approval_requests for select to authenticated
using(submitted_by=auth.uid() and public.current_staff_role() in ('HR_MANAGER','SUPER_ADMIN'));
drop policy if exists "hr and recruiters read pipeline" on public.recruitment_pipeline_cases;
create policy "owner reads own pipeline" on public.recruitment_pipeline_cases for select to authenticated
using(owner_id=auth.uid() and public.current_staff_role()='HR_MANAGER');
drop policy if exists "hr reads insights" on public.hr_ai_insight_runs;
create policy "hr reads own insights" on public.hr_ai_insight_runs for select to authenticated
using(requested_by=auth.uid() and public.current_staff_role()='HR_MANAGER');
revoke execute on function public.decide_hr_approval(uuid,public.hr_approval_status,text) from authenticated;
revoke execute on function public.submit_hr_approval(text,uuid,text,text) from authenticated;

drop policy if exists "hr reads capability requests" on public.capability_requests;
drop policy if exists "hr reads capability skills" on public.capability_request_skills;
drop policy if exists "hr reads capability ai runs" on public.capability_ai_runs;
drop policy if exists "hr reads capability decisions" on public.capability_decisions;
create policy "hr reads own capability requests" on public.capability_requests for select to authenticated
using(created_by=auth.uid() and public.current_staff_role()='HR_MANAGER');
create policy "hr reads own capability skills" on public.capability_request_skills for select to authenticated
using(exists(select 1 from public.capability_requests r where r.id=capability_request_id
  and r.created_by=auth.uid() and public.current_staff_role()='HR_MANAGER'));
create policy "hr reads own capability ai runs" on public.capability_ai_runs for select to authenticated
using(requested_by=auth.uid() and exists(select 1 from public.capability_requests r
  where r.id=capability_request_id and r.created_by=auth.uid()) and public.current_staff_role()='HR_MANAGER');
create policy "hr reads own capability decisions" on public.capability_decisions for select to authenticated
using(exists(select 1 from public.capability_requests r where r.id=capability_request_id
  and r.created_by=auth.uid() and public.current_staff_role()='HR_MANAGER'));

create or replace function public.begin_capability_ai_run(p_actor uuid,p_request uuid,p_model text,p_prompt_version text)
returns uuid language plpgsql security definer set search_path='' as $$
declare run_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext(p_actor::text));
  if not exists(select 1 from public.staff_profiles where user_id=p_actor and is_active and role='HR_MANAGER')
    or not exists(select 1 from public.capability_requests where id=p_request and created_by=p_actor) then
    raise exception 'Owned capability request and active HR required' using errcode='42501';
  end if;
  if (select count(*) from public.capability_ai_runs where requested_by=p_actor and created_at>now()-interval '1 hour')>=10 then
    raise exception 'AI hourly limit reached';
  end if;
  insert into public.capability_ai_runs(capability_request_id,requested_by,model,prompt_version)
    values(p_request,p_actor,p_model,p_prompt_version) returning id into run_id;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(p_actor,'CAPABILITY_AI_STARTED','capability_ai_run',run_id::text,jsonb_build_object('request_id',p_request));
  return run_id;
end $$;

create or replace function public.record_capability_decision(p_request uuid,p_run uuid,p_path public.capability_path,p_rationale text)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); decision_id uuid;
begin
  if public.current_staff_role() is distinct from 'HR_MANAGER'
    or not exists(select 1 from public.capability_requests where id=p_request and created_by=actor) then
    raise exception 'Owned capability request and active HR required' using errcode='42501';
  end if;
  if length(trim(coalesce(p_rationale,''))) not between 20 and 3000 then raise exception 'Decision rationale required'; end if;
  if p_run is not null and not exists(select 1 from public.capability_ai_runs
    where id=p_run and capability_request_id=p_request and requested_by=actor and status='NEEDS_REVIEW') then
    raise exception 'Reviewed analysis for this request not found';
  end if;
  insert into public.capability_decisions(capability_request_id,ai_run_id,selected_path,rationale,decided_by)
    values(p_request,p_run,p_path,trim(p_rationale),actor) returning id into decision_id;
  update public.capability_requests set status='DECIDED',updated_at=now() where id=p_request;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(actor,'CAPABILITY_HUMAN_DECISION_RECORDED','capability_request',p_request::text,
      jsonb_build_object('path',p_path,'ai_run_id',p_run));
  return decision_id;
end $$;
