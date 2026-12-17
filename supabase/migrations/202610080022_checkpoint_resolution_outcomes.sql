create or replace function public.finish_decision_checkpoint_analysis(p_checkpoint uuid,p_output jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare target public.ai_decision_checkpoints%rowtype; response public.checkpoint_responses%rowtype;
  next_version integer; result uuid; state text;
begin
  if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then
    raise exception 'Trusted service required' using errcode='42501'; end if;
  select * into target from public.ai_decision_checkpoints where id=p_checkpoint for update;
  if not found or target.status<>'UNDER_REVIEW' then raise exception 'Checkpoint unavailable' using errcode='22023'; end if;
  select * into response from public.checkpoint_responses where checkpoint_id=p_checkpoint;
  if not found then raise exception 'Candidate response unavailable' using errcode='22023'; end if;
  state:=p_output->>'status';
  if state not in ('SUPPORTED','PARTIAL','UNVERIFIED','UNKNOWN','CONTRADICTORY')
    or length(btrim(coalesce(p_output->>'reason',''))) not between 10 and 4000
    or length(coalesce(p_output->>'uncertainty',''))>2000
    or jsonb_typeof(p_output->'supportingEvidenceIds')<>'array'
    or jsonb_array_length(p_output->'supportingEvidenceIds')>10
    or (p_output->>'humanReviewRequired')::boolean is distinct from true then
    raise exception 'Invalid analysis' using errcode='22023'; end if;
  perform 1 from public.applications where id=target.application_id for update;
  select coalesce(max(analysis_version),0)+1 into next_version from public.requirement_evaluations
    where application_id=target.application_id and job_requirement_id=target.job_requirement_id;
  insert into public.requirement_evaluations(application_id,job_requirement_id,status,reason,evidence_strength,
    uncertainty_summary,recommended_action,human_review_required,analysis_version,source)
    values(target.application_id,target.job_requirement_id,state,btrim(p_output->>'reason'),
      case when state='SUPPORTED' then 'MODERATE' else 'WEAK' end,
      nullif(btrim(coalesce(p_output->>'uncertainty','')),''),
      case when state='SUPPORTED' then 'NO_ACTION' else 'REVIEW_WITH_HR' end,true,next_version,'AI') returning id into result;
  update public.ai_decision_checkpoints set status=case when state='SUPPORTED' then 'RESOLVED' else 'UNDER_REVIEW' end,
    resolution_outcome=case when state<>'SUPPORTED' then 'HUMAN_REVIEW_REQUIRED'
      when response.candidate_evidence_id is not null or response.library_id is not null then 'EVIDENCE_ADDED'
      else 'INTERPRETATION_UPDATED' end,
    resolved_at=case when state='SUPPORTED' then now() else null end,updated_at=now() where id=p_checkpoint;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(null,'SYSTEM','CHECKPOINT_REANALYZED','ai_decision_checkpoint',p_checkpoint::text,
      jsonb_build_object('application_id',target.application_id,'previous_evaluation_id',target.requirement_evaluation_id,
        'new_evaluation_id',result,'new_status',state));
  return result;
end $$;
