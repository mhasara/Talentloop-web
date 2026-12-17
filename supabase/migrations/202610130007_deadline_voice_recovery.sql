-- Keep candidate booking open for a controlled recovery period after its deadline.
create or replace function public.process_interview_scheduling_recovery() returns jsonb
language plpgsql security definer set search_path='' as $$ declare req record; settings public.interview_scheduling_settings%rowtype; reminders integer:=0; calls integer:=0; expired integer:=0; attempts integer; local_hour integer;
begin
 if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 select * into settings from public.interview_scheduling_settings where singleton;
 for req in select r.*,a.candidate_id,c.phone,p.automated_voice_contact_consent,p.timezone candidate_timezone from public.interview_scheduling_requests r join public.applications a on a.id=r.application_id join public.candidates c on c.id=a.candidate_id left join public.candidate_preferences p on p.candidate_id=a.candidate_id where r.status in('WAITING_INTERVIEWER_AVAILABILITY','WAITING_CANDIDATE') loop
   if req.status='WAITING_INTERVIEWER_AVAILABILITY' and req.booking_deadline<=now() then update public.interview_scheduling_requests set status='EXPIRED',updated_at=now() where id=req.id; insert into public.scheduling_exceptions(scheduling_request_id,exception_type,suggested_action) values(req.id,'BOOKING_DEADLINE_EXPIRED','Review the expired interviewer availability request.') on conflict do nothing; expired:=expired+1;
   elsif req.status='WAITING_INTERVIEWER_AVAILABILITY' and not exists(select 1 from public.interview_schedule_events e where e.scheduling_request_id=req.id and e.event_type='INTERVIEWER_REMINDER' and e.created_at>now()-interval '24 hours') then insert into public.interview_schedule_events(scheduling_request_id,event_type,detail) values(req.id,'INTERVIEWER_REMINDER','Availability reminder created for outstanding interviewers.'); reminders:=reminders+1;
   elsif req.status='WAITING_CANDIDATE' then
     if req.booking_deadline-now()<=make_interval(hours=>settings.first_reminder_hours) and req.booking_deadline>now() and not exists(select 1 from public.interview_schedule_events e where e.scheduling_request_id=req.id and e.event_type='CANDIDATE_BOOKING_REMINDER') then insert into public.interview_schedule_events(scheduling_request_id,event_type,visible_to_candidate,detail) values(req.id,'CANDIDATE_BOOKING_REMINDER',true,'Please choose an interview time before the booking deadline.'); reminders:=reminders+1; end if;
     select count(*) into attempts from public.voice_contact_attempts where scheduling_request_id=req.id; local_hour:=extract(hour from now() at time zone coalesce(req.candidate_timezone,req.timezone));
     if req.booking_deadline<=now() and req.booking_deadline>now()-interval '24 hours' and coalesce(req.automated_voice_contact_consent,false) and req.phone is not null and attempts<settings.max_voice_attempts and local_hour>=settings.calling_hour_start and local_hour<settings.calling_hour_end and not exists(select 1 from public.voice_contact_attempts v where v.scheduling_request_id=req.id and v.status in('QUEUED','STARTED')) then insert into public.voice_contact_attempts(scheduling_request_id,candidate_id,provider,status,attempt_number,consent_verified) values(req.id,req.candidate_id,'TWILIO','QUEUED',attempts+1,true); calls:=calls+1; insert into public.interview_schedule_events(scheduling_request_id,event_type,visible_to_candidate,detail) values(req.id,'VOICE_CONFIRMATION_QUEUED',true,'An automated scheduling call has been requested because the booking deadline passed.');
     elsif req.booking_deadline<=now()-interval '24 hours' then update public.interview_scheduling_requests set status='EXPIRED',updated_at=now() where id=req.id; insert into public.scheduling_exceptions(scheduling_request_id,exception_type,suggested_action) values(req.id,'BOOKING_DEADLINE_EXPIRED','The automated recovery window ended without a confirmed booking.') on conflict do nothing; expired:=expired+1; end if;
   end if;
 end loop;
 insert into public.audit_logs(actor_type,action,entity_type,metadata) values('SYSTEM','INTERVIEW_SCHEDULING_RECOVERY_RUN','interview_scheduling',jsonb_build_object('reminders',reminders,'voice_queued',calls,'expired',expired)); return jsonb_build_object('reminders',reminders,'voice_queued',calls,'expired',expired);
end $$;
revoke all on function public.process_interview_scheduling_recovery() from public,anon,authenticated; grant execute on function public.process_interview_scheduling_recovery() to service_role; notify pgrst,'reload schema';

create or replace function public.book_interview_slot(p_slot uuid,p_source text default 'WEB') returns uuid
language plpgsql security definer set search_path='' as $$ declare chosen public.interview_slots%rowtype; req public.interview_scheduling_requests%rowtype; app public.applications%rowtype; booking uuid; panel record;
begin
  select * into chosen from public.interview_slots where id=p_slot for update;
  if chosen.id is null then raise exception 'Interview time not found'; end if;
  select * into req from public.interview_scheduling_requests where id=chosen.scheduling_request_id for update;
  if not public.is_candidate_schedule_owner(req.id) and not (p_source='HR_MANUAL' and public.can_manage_schedule(req.id)) and not (p_source='VOICE' and current_setting('request.jwt.claim.role',true)='service_role') then raise exception 'Candidate scheduling access required' using errcode='42501'; end if;
  if chosen.status<>'AVAILABLE' then raise exception 'That time was just booked. Please choose another available time.' using errcode='40001'; end if;
  if req.status<>'WAITING_CANDIDATE' or (p_source='WEB' and req.booking_deadline<=now()) or (p_source='VOICE' and req.booking_deadline<=now()-interval '24 hours') or chosen.start_at<=now() then raise exception 'This booking invitation is no longer active'; end if;
  select * into app from public.applications where id=req.application_id;
  update public.interview_slots set status='BOOKED',version=version+1,updated_at=now() where id=p_slot and status='AVAILABLE';
  if not found then raise exception 'That time was just booked. Please choose another available time.' using errcode='40001'; end if;
  insert into public.interview_bookings(scheduling_request_id,slot_id,application_id,candidate_id,confirmation_source) values(req.id,p_slot,app.id,app.candidate_id,p_source) returning id into booking;
  for panel in select interviewer_id from public.interview_scheduling_interviewers where scheduling_request_id=req.id loop insert into public.interviews(application_id,interviewer_id,scheduled_by,scheduled_at,duration_minutes,meeting_url) values(app.id,panel.interviewer_id,req.created_by_hr,chosen.start_at,req.duration_minutes,req.meeting_url) on conflict(application_id,interviewer_id) where status='SCHEDULED' do update set scheduled_at=excluded.scheduled_at,duration_minutes=excluded.duration_minutes,meeting_url=excluded.meeting_url,updated_at=now(); end loop;
  update public.interview_scheduling_requests set status='CONFIRMED',updated_at=now() where id=req.id;
  update public.interview_slots set status='CANCELLED',version=version+1,updated_at=now() where scheduling_request_id=req.id and id<>p_slot and status='AVAILABLE';
  insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,visible_to_candidate,detail,metadata) values(req.id,auth.uid(),'INTERVIEW_CONFIRMED',true,'Interview booking confirmed.',jsonb_build_object('slot_id',p_slot,'source',p_source));
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(auth.uid(),case when p_source='WEB' then 'CANDIDATE' when p_source='VOICE' then 'SYSTEM' else 'USER' end,'INTERVIEW_BOOKED','interview_booking',booking::text,jsonb_build_object('source',p_source));
  return booking;
end $$;
revoke all on function public.book_interview_slot(uuid,text) from public,anon; grant execute on function public.book_interview_slot(uuid,text) to authenticated,service_role;
notify pgrst,'reload schema';
