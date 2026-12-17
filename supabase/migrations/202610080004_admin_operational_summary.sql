create function public.admin_operational_summary() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if public.current_staff_role() is distinct from 'SUPER_ADMIN' then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  return jsonb_build_object(
    'ai_runs_24h',(select count(*) from public.ai_analysis_runs where created_at>=now()-interval '24 hours'),
    'ai_failed_24h',(select count(*) from public.ai_analysis_runs
      where created_at>=now()-interval '24 hours' and status='FAILED'),
    'ai_waiting_for_hr',(select count(*) from public.ai_analysis_runs where status='NEEDS_REVIEW'),
    'admin_runs_failed_24h',(select count(*) from public.admin_runs
      where created_at>=now()-interval '24 hours' and status='failed'),
    'hr_ai_rate_pressure',(select count(*) from (select requested_by from public.ai_analysis_runs
      where created_at>=now()-interval '1 hour' group by requested_by having count(*)>=10) users_near_limit),
    'hr_assistant_rate_pressure',(select count(*) from (select requested_by from public.hr_assistant_runs
      where created_at>=now()-interval '1 hour' group by requested_by having count(*)>=12) users_near_limit),
    'recent_security_events',(select coalesce(jsonb_agg(jsonb_build_object('action',action,
      'entity_type',entity_type,'created_at',created_at) order by created_at desc),'[]'::jsonb)
      from (select action,entity_type,created_at from public.audit_logs
        where action ilike '%ACCESS%' or action ilike '%ROLE%' or action ilike '%SUSPEND%'
          or action ilike '%RATE%'
        order by created_at desc limit 10) security_events)
  );
end $$;
revoke all on function public.admin_operational_summary() from public,anon;
grant execute on function public.admin_operational_summary() to authenticated;
notify pgrst, 'reload schema';
