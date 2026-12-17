-- Reuse the candidate's Evidence Passport; preserve the linked library item on
-- the immutable checkpoint response.
alter table public.checkpoint_responses add column library_id uuid references public.candidate_evidence_library(id);

create function public.respond_to_decision_checkpoint(p_checkpoint uuid,p_type text,p_text text,p_evidence uuid,p_library uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare target public.ai_decision_checkpoints%rowtype; result uuid;
begin
  select * into target from public.ai_decision_checkpoints where id=p_checkpoint for update;
  if not found or not public.is_candidate_owner(target.candidate_id) then raise exception 'Checkpoint unavailable' using errcode='42501'; end if;
  if target.status not in ('OPEN','VIEWED') or (target.expires_at is not null and target.expires_at<=now()) then
    raise exception 'Clarification window is closed' using errcode='22023'; end if;
  if p_type not in ('CLARIFICATION','EXISTING_EVIDENCE','NEW_EVIDENCE','CONFIRM_INTERPRETATION')
    or (p_type='CLARIFICATION' and length(btrim(coalesce(p_text,''))) not between 10 and 3000)
    or (p_type<>'CLARIFICATION' and p_text is not null)
    or (p_type in ('EXISTING_EVIDENCE','NEW_EVIDENCE') and (p_evidence is null and p_library is null))
    or (p_type='CONFIRM_INTERPRETATION' and (p_evidence is not null or p_library is not null))
    or (p_evidence is not null and p_library is not null) then
    raise exception 'Invalid clarification' using errcode='22023'; end if;
  if p_evidence is not null and not exists(select 1 from public.candidate_evidence e
      where e.id=p_evidence and e.application_id=target.application_id and e.requirement_id=target.job_requirement_id
        and e.submitted_by=auth.uid()) then raise exception 'Evidence unavailable' using errcode='42501'; end if;
  if p_library is not null then
    if not exists(select 1 from public.candidate_evidence_library l where l.id=p_library
      and l.candidate_id=target.candidate_id and l.archived_at is null) then
      raise exception 'Library evidence unavailable' using errcode='42501'; end if;
    perform public.link_candidate_library_item(p_library,target.application_id,target.job_requirement_id);
  end if;
  insert into public.checkpoint_responses(checkpoint_id,candidate_id,response_type,clarification_text,candidate_evidence_id,library_id)
    values(p_checkpoint,target.candidate_id,p_type,nullif(btrim(coalesce(p_text,'')),''),p_evidence,p_library) returning id into result;
  update public.ai_decision_checkpoints set status=case when p_type='CONFIRM_INTERPRETATION' then 'RESOLVED' else 'UNDER_REVIEW' end,
    candidate_confirmed=(p_type='CONFIRM_INTERPRETATION'),resolution_outcome=case when p_type='CONFIRM_INTERPRETATION' then 'NO_CHANGE' else null end,
    responded_at=now(),resolved_at=case when p_type='CONFIRM_INTERPRETATION' then now() else null end,updated_at=now() where id=p_checkpoint;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','CHECKPOINT_RESPONDED','ai_decision_checkpoint',p_checkpoint::text,
      jsonb_build_object('application_id',target.application_id,'response_type',p_type,'previous_state',target.status));
  return result;
end $$;
revoke all on function public.respond_to_decision_checkpoint(uuid,text,text,uuid,uuid) from public,anon;
grant execute on function public.respond_to_decision_checkpoint(uuid,text,text,uuid,uuid) to authenticated;
