create table public.hr_job_reality_ai_runs (
  id uuid primary key default gen_random_uuid(),
  vacancy_id uuid not null references public.vacancies(id) on delete cascade,
  requested_by uuid not null references public.staff_profiles(user_id),
  created_at timestamptz not null default now()
);
create index hr_job_reality_ai_runs_rate on public.hr_job_reality_ai_runs(requested_by,created_at desc);
alter table public.hr_job_reality_ai_runs enable row level security;
revoke all on public.hr_job_reality_ai_runs from anon,authenticated;
create function public.begin_hr_job_reality_ai_run(p_vacancy uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.can_manage_vacancy(p_vacancy) then
    raise exception 'Job outside HR scope' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if (select count(*) from public.hr_job_reality_ai_runs where requested_by=auth.uid()
    and created_at>now()-interval '1 hour')>=10 then
    raise exception 'Assistant hourly limit reached' using errcode='22023';
  end if;
  insert into public.hr_job_reality_ai_runs(vacancy_id,requested_by)
    values(p_vacancy,auth.uid()) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','HR_JOB_REALITY_ASSISTANT_USED','hr_job_reality_ai_run',result::text,
      jsonb_build_object('vacancy_id',p_vacancy));
  return result;
end $$;
revoke all on function public.begin_hr_job_reality_ai_run(uuid) from public,anon;
grant execute on function public.begin_hr_job_reality_ai_run(uuid) to authenticated;
