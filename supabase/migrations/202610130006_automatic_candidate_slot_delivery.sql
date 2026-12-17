-- Publish candidate-safe slots after the final panel member submits availability.
-- HR keeps manual recalculation only for exception recovery.
create or replace function public.generate_interview_slots_internal(p_request uuid,p_actor uuid) returns integer
language plpgsql security definer set search_path='' as $$
declare req public.interview_scheduling_requests%rowtype; candidate_start timestamptz; made integer:=0; panel_count integer;
begin
  select * into req from public.interview_scheduling_requests where id=p_request for update;
  if req.id is null then raise exception 'Scheduling request not found'; end if;
  if req.status not in('WAITING_INTERVIEWER_AVAILABILITY','READY_FOR_CANDIDATE','WAITING_CANDIDATE','CONFLICT') then raise exception 'Schedule cannot be recalculated'; end if;
  select count(*) into panel_count from public.interview_scheduling_interviewers where scheduling_request_id=p_request;
  if panel_count=0 or exists(select 1 from public.interview_scheduling_interviewers where scheduling_request_id=p_request and response_status<>'AVAILABILITY_SUBMITTED') then raise exception 'All interviewers must submit availability'; end if;
  update public.interview_slots set status='CANCELLED',version=version+1,updated_at=now() where scheduling_request_id=p_request and status='AVAILABLE';
  for candidate_start in select g from generate_series(req.date_range_start::timestamp at time zone req.timezone,((req.date_range_end+1)::timestamp at time zone req.timezone)-make_interval(mins=>req.duration_minutes),make_interval(mins=>greatest(15,req.duration_minutes+req.buffer_minutes))) g loop
    if (select count(distinct a.interviewer_id) from public.interviewer_availability a where a.scheduling_request_id=p_request and a.start_at<=candidate_start and a.end_at>=candidate_start+make_interval(mins=>req.duration_minutes+req.buffer_minutes))=panel_count
      and not exists(select 1 from public.interviews i join public.interview_scheduling_interviewers x on x.interviewer_id=i.interviewer_id where x.scheduling_request_id=p_request and i.status='SCHEDULED' and tstzrange(i.scheduled_at,i.scheduled_at+make_interval(mins=>i.duration_minutes),'[)') && tstzrange(candidate_start,candidate_start+make_interval(mins=>req.duration_minutes+req.buffer_minutes),'[)')) then
      insert into public.interview_slots(scheduling_request_id,start_at,end_at,timezone) values(p_request,candidate_start,candidate_start+make_interval(mins=>req.duration_minutes),req.timezone)
      on conflict(scheduling_request_id,start_at) do update set status='AVAILABLE',end_at=excluded.end_at,version=public.interview_slots.version+1,updated_at=now(); made:=made+1;
    end if;
  end loop;
  if made=0 then
    update public.interview_scheduling_requests set status='CONFLICT',updated_at=now() where id=p_request;
    insert into public.scheduling_exceptions(scheduling_request_id,exception_type,suggested_action) values(p_request,'NO_COMMON_SLOTS','Ask the interview panel for additional availability.') on conflict do nothing;
    insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,detail) values(p_request,p_actor,'AUTOMATIC_SLOT_GENERATION_FAILED','No common panel times were found. HR attention is required.');
  else
    update public.interview_scheduling_requests set status='WAITING_CANDIDATE',updated_at=now() where id=p_request;
    update public.scheduling_exceptions set status='RESOLVED',resolved_at=now() where scheduling_request_id=p_request and exception_type='NO_COMMON_SLOTS' and status='OPEN';
    insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,visible_to_candidate,detail,metadata)
    values(p_request,p_actor,'CANDIDATE_INVITED',true,'Your interview time options are ready. Choose a time and confirm your booking.',jsonb_build_object('slot_count',made,'delivery','AUTOMATIC'));
  end if;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(p_actor,case when p_actor is null then 'SYSTEM' else 'USER' end,'INTERVIEW_SLOTS_AUTOMATICALLY_GENERATED','interview_scheduling_request',p_request::text,jsonb_build_object('slot_count',made));
  return made;
end $$;
revoke all on function public.generate_interview_slots_internal(uuid,uuid) from public,anon,authenticated;

create or replace function public.submit_interviewer_availability(p_request uuid,p_timezone text,p_intervals jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); item jsonb; starts timestamptz; ends timestamptz; req public.interview_scheduling_requests%rowtype; all_ready boolean; generated integer;
begin
  if not public.is_assigned_interviewer(p_request) then raise exception 'Assigned interviewer required' using errcode='42501'; end if;
  select * into req from public.interview_scheduling_requests where id=p_request for update;
  if req.status<>'WAITING_INTERVIEWER_AVAILABILITY' or jsonb_typeof(p_intervals)<>'array' or jsonb_array_length(p_intervals) not between 1 and 30 then raise exception 'Availability request is locked or invalid'; end if;
  delete from public.interviewer_availability where scheduling_request_id=p_request and interviewer_id=actor;
  for item in select value from jsonb_array_elements(p_intervals) loop
    begin starts=(item->>'start_at')::timestamptz; ends=(item->>'end_at')::timestamptz; exception when others then raise exception 'Invalid availability time'; end;
    if ends-starts < make_interval(mins=>req.duration_minutes) or starts < (req.date_range_start::timestamp at time zone req.timezone) or ends > ((req.date_range_end+1)::timestamp at time zone req.timezone) or exists(select 1 from public.interviewer_availability a where a.scheduling_request_id=p_request and a.interviewer_id=actor and tstzrange(a.start_at,a.end_at,'[)') && tstzrange(starts,ends,'[)')) then raise exception 'Availability is outside the range, too short, or overlapping'; end if;
    insert into public.interviewer_availability(scheduling_request_id,interviewer_id,start_at,end_at,timezone) values(p_request,actor,starts,ends,p_timezone);
  end loop;
  update public.interview_scheduling_interviewers set response_status='AVAILABILITY_SUBMITTED',responded_at=now() where scheduling_request_id=p_request and interviewer_id=actor;
  insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,detail) values(p_request,actor,'INTERVIEWER_AVAILABILITY_SUBMITTED','An assigned interviewer submitted availability.');
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id) values(actor,'USER','INTERVIEWER_AVAILABILITY_SUBMITTED','interview_scheduling_request',p_request::text);
  select not exists(select 1 from public.interview_scheduling_interviewers where scheduling_request_id=p_request and response_status<>'AVAILABILITY_SUBMITTED') into all_ready;
  if all_ready then generated:=public.generate_interview_slots_internal(p_request,actor); end if;
end $$;

create or replace function public.calculate_interview_slots(p_request uuid) returns integer
language plpgsql security definer set search_path='' as $$
begin
  if not public.can_manage_schedule(p_request) then raise exception 'HR scheduling access required' using errcode='42501'; end if;
  return public.generate_interview_slots_internal(p_request,auth.uid());
end $$;
revoke all on function public.submit_interviewer_availability(uuid,text,jsonb),public.calculate_interview_slots(uuid) from public,anon;
grant execute on function public.submit_interviewer_availability(uuid,text,jsonb),public.calculate_interview_slots(uuid) to authenticated;
notify pgrst,'reload schema';
