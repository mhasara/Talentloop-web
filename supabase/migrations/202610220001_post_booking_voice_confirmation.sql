-- One consent-gated automated call after a candidate confirms an interview online.
-- The call only records the candidate's confirmation or request for human follow-up.
create or replace function public.process_interview_scheduling_recovery() returns jsonb
language plpgsql security definer set search_path='' as $$
declare req record; settings public.interview_scheduling_settings%rowtype; reminders integer:=0; calls integer:=0; expired integer:=0; attempts integer; local_hour integer;
begin
 if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 select * into settings from public.interview_scheduling_settings where singleton;
 for req in
   select r.*,a.candidate_id,c.phone,p.automated_voice_contact_consent,p.timezone candidate_timezone
   from public.interview_scheduling_requests r join public.applications a on a.id=r.application_id
   join public.candidates c on c.id=a.candidate_id left join public.candidate_preferences p on p.candidate_id=a.candidate_id
   where r.status in('WAITING_INTERVIEWER_AVAILABILITY','WAITING_CANDIDATE')
 loop
   if req.status='WAITING_INTERVIEWER_AVAILABILITY' and req.booking_deadline<=now() then
     update public.interview_scheduling_requests set status='EXPIRED',updated_at=now() where id=req.id;
     insert into public.scheduling_exceptions(scheduling_request_id,exception_type,suggested_action) values(req.id,'BOOKING_DEADLINE_EXPIRED','Review the expired interviewer availability request.') on conflict do nothing; expired:=expired+1;
   elsif req.status='WAITING_INTERVIEWER_AVAILABILITY' and not exists(select 1 from public.interview_schedule_events e where e.scheduling_request_id=req.id and e.event_type='INTERVIEWER_REMINDER' and e.created_at>now()-interval '24 hours') then
     insert into public.interview_schedule_events(scheduling_request_id,event_type,detail) values(req.id,'INTERVIEWER_REMINDER','Availability reminder created for outstanding interviewers.'); reminders:=reminders+1;
   elsif req.status='WAITING_CANDIDATE' then
     if req.booking_deadline-now()<=make_interval(hours=>settings.first_reminder_hours) and req.booking_deadline>now() and not exists(select 1 from public.interview_schedule_events e where e.scheduling_request_id=req.id and e.event_type='CANDIDATE_BOOKING_REMINDER') then
       insert into public.interview_schedule_events(scheduling_request_id,event_type,visible_to_candidate,detail) values(req.id,'CANDIDATE_BOOKING_REMINDER',true,'Please choose an interview time before the booking deadline.'); reminders:=reminders+1;
     end if;
     select count(*) into attempts from public.voice_contact_attempts where scheduling_request_id=req.id;
     local_hour:=extract(hour from now() at time zone coalesce(req.candidate_timezone,req.timezone));
     if req.booking_deadline<=now() and req.booking_deadline>now()-interval '24 hours' and coalesce(req.automated_voice_contact_consent,false) and req.phone is not null and attempts<settings.max_voice_attempts and local_hour>=settings.calling_hour_start and local_hour<settings.calling_hour_end and not exists(select 1 from public.voice_contact_attempts v where v.scheduling_request_id=req.id and v.status in('QUEUED','STARTED')) then
       insert into public.voice_contact_attempts(scheduling_request_id,candidate_id,provider,status,attempt_number,consent_verified) values(req.id,req.candidate_id,'TWILIO','QUEUED',attempts+1,true);
       calls:=calls+1;
       insert into public.interview_schedule_events(scheduling_request_id,event_type,visible_to_candidate,detail) values(req.id,'VOICE_CONFIRMATION_QUEUED',true,'An automated scheduling call has been requested because the booking deadline passed.');
     elsif req.booking_deadline<=now()-interval '24 hours' then
       update public.interview_scheduling_requests set status='EXPIRED',updated_at=now() where id=req.id;
       insert into public.scheduling_exceptions(scheduling_request_id,exception_type,suggested_action) values(req.id,'BOOKING_DEADLINE_EXPIRED','The automated recovery window ended without a confirmed booking.') on conflict do nothing; expired:=expired+1;
     end if;
   end if;
 end loop;
 -- Confirmed bookings are selected independently: the reminder is queued once and never writes to booking state.
 for req in
   select r.id request_id,r.timezone,r.booking_deadline,b.confirmed_at,b.candidate_id,c.phone,p.automated_voice_contact_consent,p.timezone candidate_timezone
   from public.interview_bookings b join public.interview_scheduling_requests r on r.id=b.scheduling_request_id
   join public.candidates c on c.id=b.candidate_id left join public.candidate_preferences p on p.candidate_id=b.candidate_id
   where b.status='CONFIRMED' and b.confirmation_source='WEB' and r.status='CONFIRMED'
     and b.confirmed_at<=now()-interval '5 minutes' and b.confirmed_at>now()-interval '7 days'
     and coalesce(p.automated_voice_contact_consent,false) and c.phone is not null
     and not exists(select 1 from public.voice_contact_attempts v where v.scheduling_request_id=r.id)
 loop
   local_hour:=extract(hour from now() at time zone coalesce(req.candidate_timezone,req.timezone));
   if local_hour>=settings.calling_hour_start and local_hour<settings.calling_hour_end then
     insert into public.voice_contact_attempts(scheduling_request_id,candidate_id,provider,status,attempt_number,consent_verified) values(req.request_id,req.candidate_id,'TWILIO','QUEUED',1,true);
     insert into public.interview_schedule_events(scheduling_request_id,event_type,visible_to_candidate,detail) values(req.request_id,'VOICE_BOOKING_CONFIRMATION_QUEUED',true,'A one-time automated call was queued to confirm the booked interview time.'); calls:=calls+1;
   end if;
 end loop;
 insert into public.audit_logs(actor_type,action,entity_type,metadata) values('SYSTEM','INTERVIEW_SCHEDULING_RECOVERY_RUN','interview_scheduling',jsonb_build_object('reminders',reminders,'voice_queued',calls,'expired',expired));
 return jsonb_build_object('reminders',reminders,'voice_queued',calls,'expired',expired);
end $$;
revoke all on function public.process_interview_scheduling_recovery() from public,anon,authenticated;
grant execute on function public.process_interview_scheduling_recovery() to service_role;
notify pgrst,'reload schema';
