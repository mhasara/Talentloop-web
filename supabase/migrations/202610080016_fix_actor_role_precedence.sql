create or replace function public.current_actor_role() returns text
language sql stable security definer set search_path='' as $$
  select case
    when exists(select 1 from public.staff_profiles s where s.user_id=auth.uid() and s.is_active and s.role='SUPER_ADMIN') then 'ADMIN'
    when exists(select 1 from public.staff_profiles s where s.user_id=auth.uid() and s.is_active and s.role='HR_MANAGER') then 'HR'
    when exists(select 1 from public.staff_profiles s where s.user_id=auth.uid()) then null
    when exists(select 1 from public.candidates c where c.auth_user_id=auth.uid() and c.privacy_status='ACTIVE') then 'CANDIDATE'
    else null
  end
$$;
revoke all on function public.current_actor_role() from public,anon;
grant execute on function public.current_actor_role() to authenticated;
