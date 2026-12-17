create or replace function public.admin_user_directory() returns table(
  user_id uuid,email text,full_name text,account_role text,account_status text,created_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if public.current_staff_role() is distinct from 'SUPER_ADMIN' then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  return query
    select s.user_id,s.email,s.full_name,
      case when s.role='SUPER_ADMIN' then 'ADMIN' when s.role='INTERVIEWER' then 'INTERVIEWER' else 'HR' end,
      case when s.is_active then 'ACTIVE' else 'SUSPENDED' end,s.created_at
      from public.staff_profiles s where s.role in ('SUPER_ADMIN','HR_MANAGER','INTERVIEWER')
    union all
    select c.auth_user_id,c.email,c.full_name,'CANDIDATE',c.privacy_status,c.created_at
      from public.candidates c where c.auth_user_id is not null
    order by created_at desc;
end $$;
revoke all on function public.admin_user_directory() from public,anon;
grant execute on function public.admin_user_directory() to authenticated;
