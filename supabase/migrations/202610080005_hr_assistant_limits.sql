create table public.hr_assistant_runs (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid not null references public.staff_profiles(user_id),
  application_id uuid not null references public.applications(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index hr_assistant_runs_rate on public.hr_assistant_runs(requested_by,created_at desc);
alter table public.hr_assistant_runs enable row level security;
revoke all on public.hr_assistant_runs from anon,authenticated;

create function public.begin_hr_assistant_run(p_application uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.can_review_application(p_application) then
    raise exception 'Application outside HR scope' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if (select count(*) from public.hr_assistant_runs where requested_by=auth.uid()
    and created_at>now()-interval '1 hour')>=15 then
    raise exception 'Assistant hourly limit reached' using errcode='22023';
  end if;
  insert into public.hr_assistant_runs(requested_by,application_id)
    values(auth.uid(),p_application) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','HR_ASSISTANT_USED','hr_assistant_run',result::text,
      jsonb_build_object('application_id',p_application));
  return result;
end $$;
revoke all on function public.begin_hr_assistant_run(uuid) from public,anon;
grant execute on function public.begin_hr_assistant_run(uuid) to authenticated;
