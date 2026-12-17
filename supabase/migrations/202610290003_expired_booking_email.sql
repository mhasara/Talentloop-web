-- Queue one candidate-facing event as soon as an unconfirmed interview booking
-- deadline has passed. The Edge Function sends the corresponding email.
create unique index if not exists interview_schedule_one_expiry_email
  on public.interview_schedule_events(scheduling_request_id)
  where event_type='CANDIDATE_BOOKING_EXPIRED';

create or replace function public.queue_expired_candidate_booking_emails() returns integer
language plpgsql security definer set search_path='' as $$
declare queued integer;
begin
  insert into public.interview_schedule_events(scheduling_request_id,event_type,visible_to_candidate,detail)
  select r.id,'CANDIDATE_BOOKING_EXPIRED',true,
    'The interview booking deadline passed. Reply to the email or contact HR if you still want to schedule.'
  from public.interview_scheduling_requests r
  left join public.interview_bookings b on b.scheduling_request_id=r.id and b.status='CONFIRMED'
  where r.status in('WAITING_CANDIDATE','EXPIRED') and r.booking_deadline<=now() and b.id is null
  on conflict do nothing;
  get diagnostics queued = row_count;
  return queued;
end $$;
revoke all on function public.queue_expired_candidate_booking_emails() from public,anon,authenticated;
grant execute on function public.queue_expired_candidate_booking_emails() to service_role;
notify pgrst,'reload schema';
