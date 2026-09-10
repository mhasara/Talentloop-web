create type public.app_role as enum ('HR', 'RECRUITER', 'EMPLOYEE');

create table public.staff_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null,
  role public.app_role not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  constraint staff_profiles_email_normalized check (email = lower(trim(email)))
);

create unique index staff_profiles_email_unique on public.staff_profiles (lower(email));
create index staff_profiles_role_active_idx on public.staff_profiles (role, is_active);

alter table public.staff_profiles enable row level security;
grant select on public.staff_profiles to authenticated;

create or replace function public.current_staff_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select role
  from public.staff_profiles
  where user_id = auth.uid() and is_active = true
$$;

revoke all on function public.current_staff_role() from public;
grant execute on function public.current_staff_role() to authenticated;

create policy "staff can read their profile"
on public.staff_profiles for select
to authenticated
using (user_id = auth.uid());

create policy "hr can read staff profiles"
on public.staff_profiles for select
to authenticated
using (public.current_staff_role() = 'HR');

-- Writes are intentionally omitted. Account/profile mutations must pass through
-- an HR-authorized Edge Function using the service role and creating an audit log.

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id),
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_logs_actor_created_idx on public.audit_logs (actor_user_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id, created_at desc);

alter table public.audit_logs enable row level security;
grant select on public.audit_logs to authenticated;

create policy "hr can read audit logs"
on public.audit_logs for select
to authenticated
using (public.current_staff_role() = 'HR');

revoke insert, update, delete on public.audit_logs from authenticated, anon;
