create extension if not exists pg_net with schema extensions;
do $$ begin
  if not exists(select 1 from vault.decrypted_secrets where name='interview_scheduler_token') then perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'interview_scheduler_token','Authenticates the interview recovery cron callback'); end if;
end $$;
create or replace function public.verify_interview_scheduler_token(p_token text) returns boolean language sql stable security definer set search_path='' as $$
  select coalesce(p_token=(select decrypted_secret from vault.decrypted_secrets where name='interview_scheduler_token' limit 1),false)
$$;
revoke all on function public.verify_interview_scheduler_token(text) from public,anon,authenticated; grant execute on function public.verify_interview_scheduler_token(text) to service_role;
do $$ begin
  if not exists(select 1 from cron.job where jobname='interview-voice-dispatch') then
    perform cron.schedule('interview-voice-dispatch','2,17,32,47 * * * *',$job$
      select net.http_post(url:='https://jzuourwmdbdnbckudmpy.supabase.co/functions/v1/process-scheduling-recovery',headers:=jsonb_build_object('Content-Type','application/json','x-scheduler-token',(select decrypted_secret from vault.decrypted_secrets where name='interview_scheduler_token' limit 1)),body:='{}'::jsonb,timeout_milliseconds:=20000)
    $job$);
  end if;
end $$;
notify pgrst,'reload schema';
