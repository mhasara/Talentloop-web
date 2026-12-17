-- Metadata-only rate limit for candidate assistant requests. No prompt or answer is retained.
create table public.candidate_assistant_runs (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  application_id uuid not null references public.applications(id) on delete cascade,
  requested_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
create index candidate_assistant_runs_rate on public.candidate_assistant_runs(requested_by,created_at desc);
alter table public.candidate_assistant_runs enable row level security;
revoke all on public.candidate_assistant_runs from anon,authenticated;

create function public.begin_candidate_assistant_run(p_application uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare owner_id uuid; result uuid;
begin
  select a.candidate_id into owner_id from public.applications a
  join public.candidates c on c.id=a.candidate_id
  where a.id=p_application and c.auth_user_id=auth.uid() and c.privacy_status='ACTIVE';
  if owner_id is null then raise exception 'Application unavailable' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if (select count(*) from public.candidate_assistant_runs
      where requested_by=auth.uid() and created_at>now()-interval '1 hour')>=10 then
    raise exception 'Assistant hourly limit reached' using errcode='22023';
  end if;
  insert into public.candidate_assistant_runs(candidate_id,application_id,requested_by)
    values(owner_id,p_application,auth.uid()) returning id into result;
  return result;
end $$;
revoke all on function public.begin_candidate_assistant_run(uuid) from public,anon;
grant execute on function public.begin_candidate_assistant_run(uuid) to authenticated;
