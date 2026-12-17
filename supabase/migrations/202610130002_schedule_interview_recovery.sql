-- Run deterministic reminder, expiry and consent-gated recovery checks every 15 minutes.
create extension if not exists pg_cron with schema pg_catalog;

create function public.run_interview_scheduling_recovery_cron() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if session_user not in ('postgres','supabase_admin') then
    raise exception 'Database scheduler required' using errcode='42501';
  end if;
  perform set_config('request.jwt.claim.role','service_role',true);
  return public.process_interview_scheduling_recovery();
end $$;
revoke all on function public.run_interview_scheduling_recovery_cron() from public,anon,authenticated,service_role;

do $$
begin
  if not exists(select 1 from cron.job where jobname='interview-scheduling-recovery') then
    perform cron.schedule('interview-scheduling-recovery','*/15 * * * *','select public.run_interview_scheduling_recovery_cron()');
  end if;
end $$;
