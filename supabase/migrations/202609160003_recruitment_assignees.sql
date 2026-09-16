-- HR needs a minimal directory for recruitment assignment controls. Direct
-- staff_profiles reads remain restricted; this function exposes only the ID,
-- display name and requested recruitment role of active staff.
create function public.list_recruitment_assignees(p_role text)
returns table(user_id uuid, full_name text, role text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  requested_role text := upper(trim(coalesce(p_role, '')));
  actor_role text := coalesce(public.current_staff_role()::text, '');
begin
  if actor_role <> 'HR_MANAGER' and not (actor_role = 'RECRUITER' and requested_role = 'INTERVIEWER') then
    raise exception 'Recruitment directory access required' using errcode = '42501';
  end if;

  if requested_role not in ('HIRING_MANAGER', 'RECRUITER', 'INTERVIEWER') then
    raise exception 'Unsupported recruitment assignment role' using errcode = '22023';
  end if;

  return query
  select profile.user_id, profile.full_name, profile.role::text
  from public.staff_profiles profile
  where profile.is_active and profile.role::text = requested_role
  order by lower(profile.full_name), profile.user_id;
end
$$;

revoke all on function public.list_recruitment_assignees(text) from public, anon;
grant execute on function public.list_recruitment_assignees(text) to authenticated;
