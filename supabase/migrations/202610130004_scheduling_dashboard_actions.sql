create function public.manage_interview_scheduling_request(p_request uuid,p_action text) returns void
language plpgsql security definer set search_path='' as $$
declare current_status text;
begin
  if not public.can_manage_schedule(p_request) then raise exception 'HR scheduling access required' using errcode='42501'; end if;
  select status into current_status from public.interview_scheduling_requests where id=p_request for update;
  if p_action='REMIND' then
    if current_status='WAITING_CANDIDATE' then
      insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,visible_to_candidate,detail)
      values(p_request,auth.uid(),'CANDIDATE_BOOKING_REMINDER',true,'HR sent an interview booking reminder.');
    elsif current_status='WAITING_INTERVIEWER_AVAILABILITY' then
      insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,detail)
      values(p_request,auth.uid(),'INTERVIEWER_REMINDER','HR sent an availability reminder to the interview panel.');
    else raise exception 'This request does not need a reminder'; end if;
  elsif p_action='CANCEL' then
    if current_status in('CANCELLED','COMPLETED') then raise exception 'This request can no longer be cancelled'; end if;
    update public.interview_scheduling_requests set status='CANCELLED',updated_at=now() where id=p_request;
    update public.interview_slots set status='CANCELLED',version=version+1,updated_at=now() where scheduling_request_id=p_request and status in('AVAILABLE','HELD');
    update public.interview_bookings set status='CANCELLED',updated_at=now() where scheduling_request_id=p_request and status='CONFIRMED';
    update public.interviews i set status='CANCELLED',updated_at=now() from public.interview_scheduling_requests r where r.id=p_request and i.application_id=r.application_id and i.status='SCHEDULED';
    insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,visible_to_candidate,detail) values(p_request,auth.uid(),'INTERVIEW_CANCELLED',true,'HR cancelled this interview scheduling request.');
  else raise exception 'Unsupported scheduling action'; end if;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
  values(auth.uid(),'USER','INTERVIEW_SCHEDULING_'||p_action,'interview_scheduling_request',p_request::text,jsonb_build_object('previous_status',current_status));
end $$;
revoke all on function public.manage_interview_scheduling_request(uuid,text) from public,anon;
grant execute on function public.manage_interview_scheduling_request(uuid,text) to authenticated;

create function public.resolve_scheduling_exception(p_exception uuid) returns void
language plpgsql security definer set search_path='' as $$
declare request_id uuid;
begin
  select scheduling_request_id into request_id from public.scheduling_exceptions where id=p_exception and status='OPEN' for update;
  if request_id is null or not public.can_manage_schedule(request_id) then raise exception 'Scheduling exception unavailable' using errcode='42501'; end if;
  update public.scheduling_exceptions set status='RESOLVED',resolved_at=now() where id=p_exception;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(auth.uid(),'USER','SCHEDULING_EXCEPTION_RESOLVED','scheduling_exception',p_exception::text,jsonb_build_object('request_id',request_id));
end $$;
revoke all on function public.resolve_scheduling_exception(uuid) from public,anon;
grant execute on function public.resolve_scheduling_exception(uuid) to authenticated;
