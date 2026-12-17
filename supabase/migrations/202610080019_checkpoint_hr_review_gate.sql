-- HR may close a checkpoint with a recorded reason. An unanswered checkpoint
-- must be addressed before recording a final HR decision.
create function public.close_decision_checkpoint_hr(p_checkpoint uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare target public.ai_decision_checkpoints%rowtype;
begin
  select * into target from public.ai_decision_checkpoints where id=p_checkpoint for update;
  if not found or not public.can_review_application(target.application_id) then
    raise exception 'Checkpoint outside HR scope' using errcode='42501'; end if;
  if target.status not in ('OPEN','VIEWED','UNDER_REVIEW')
    or length(btrim(coalesce(p_reason,''))) not between 20 and 2000 then
    raise exception 'A current checkpoint and review reason are required' using errcode='22023'; end if;
  update public.ai_decision_checkpoints set status='RESOLVED',resolution_outcome='HUMAN_REVIEW_REQUIRED',
    resolved_at=now(),updated_at=now() where id=p_checkpoint;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','CHECKPOINT_HR_CLOSED','ai_decision_checkpoint',p_checkpoint::text,
      jsonb_build_object('application_id',target.application_id,'previous_state',target.status,'reason',btrim(p_reason)));
end $$;
revoke all on function public.close_decision_checkpoint_hr(uuid,text) from public,anon;
grant execute on function public.close_decision_checkpoint_hr(uuid,text) to authenticated;

create function public.require_checkpoint_response_before_hr_decision() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.ai_decision_checkpoints c where c.application_id=new.application_id
      and c.status in ('OPEN','VIEWED') and (c.expires_at is null or c.expires_at>now())) then
    raise exception 'Review open candidate clarifications before recording this decision' using errcode='22023';
  end if;
  return new;
end $$;
revoke all on function public.require_checkpoint_response_before_hr_decision() from public;
create trigger require_checkpoint_response_before_hr_decision before insert on public.hr_decision_ledger
  for each row execute function public.require_checkpoint_response_before_hr_decision();
