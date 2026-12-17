-- The booking expiry email should be dispatched within one minute of deadline.
do $$
declare dispatcher_job_id bigint;
begin
  select jobid into dispatcher_job_id from cron.job where jobname='interview-voice-dispatch';
  if dispatcher_job_id is not null then
    perform cron.alter_job(dispatcher_job_id,schedule=>'* * * * *');
  end if;
end $$;
