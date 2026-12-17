-- An answered clarification must not be recreated by a later AI draft.
create unique index ai_decision_checkpoints_one_per_requirement
  on public.ai_decision_checkpoints(application_id,job_requirement_id);

create or replace function public.create_ai_decision_checkpoint() returns trigger language plpgsql security definer set search_path='' as $$
declare requirement public.job_requirements%rowtype; app public.applications%rowtype; checkpoint_id uuid;
begin
  if new.source <> 'AI' or new.status not in ('PARTIAL','UNVERIFIED','UNKNOWN','CONTRADICTORY')
    or new.recommended_action in ('NO_ACTION','REVIEW_WITH_HR','RESOLVE_IN_INTERVIEW') then return new; end if;
  select * into requirement from public.job_requirements where id=new.job_requirement_id;
  select * into app from public.applications where id=new.application_id;
  if requirement.importance not in ('HIGH','CRITICAL') or requirement.category in ('LICENSING','WORK_AUTHORIZATION','LEGAL','COMPLIANCE')
    or app.stage::text in ('HIRED','REJECTED','WITHDRAWN') then return new; end if;
  if exists(select 1 from public.ai_decision_checkpoints where application_id=new.application_id
    and job_requirement_id=new.job_requirement_id) then return new; end if;
  insert into public.ai_decision_checkpoints(application_id,candidate_id,job_requirement_id,requirement_evaluation_id,
    trigger_reason,candidate_visible_summary,uncertainty_summary,importance)
    values(new.application_id,app.candidate_id,new.job_requirement_id,new.id,
      'Important requirement needs candidate clarification',
      left(new.reason,1000),
      coalesce(nullif(btrim(new.uncertainty_summary),''),'Additional information may help HR review this requirement.'),requirement.importance)
    on conflict (application_id,job_requirement_id) do nothing returning id into checkpoint_id;
  if checkpoint_id is not null then
    insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
      values(null,'SYSTEM','CHECKPOINT_CREATED','ai_decision_checkpoint',checkpoint_id::text,
        jsonb_build_object('application_id',new.application_id,'evaluation_id',new.id,'status',new.status));
  end if;
  return new;
end $$;
