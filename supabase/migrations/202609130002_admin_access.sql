drop policy "hr can read staff profiles" on public.staff_profiles;
drop policy "hr can read audit logs" on public.audit_logs;
create policy "admin can read staff profiles" on public.staff_profiles for select to authenticated
using (public.current_staff_role() = 'SUPER_ADMIN');
create policy "admin can read audit logs" on public.audit_logs for select to authenticated
using (public.current_staff_role() = 'SUPER_ADMIN');
revoke insert, update, delete on public.staff_profiles from anon, authenticated;
create index audit_logs_created_idx on public.audit_logs (created_at desc, id);

-- Audit creation and updates in the same transaction as the profile write.
create function public.audit_staff_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare actor uuid;
begin
  actor := nullif(current_setting('app.actor_id', true), '')::uuid;
  if TG_OP = 'INSERT' then actor := new.created_by; end if;
  if actor is null or not exists (select 1 from public.staff_profiles where user_id = actor and is_active and role = 'SUPER_ADMIN') then
    raise exception 'Active super administrator required';
  end if;
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
  values(actor, case when TG_OP = 'INSERT' then 'USER_INVITED'
    when old.role is distinct from new.role then 'USER_ROLE_CHANGED'
    when new.is_active then 'USER_ACTIVATED' else 'USER_SUSPENDED' end,
    'staff_profile', new.user_id::text,
    case when TG_OP = 'INSERT' then jsonb_build_object('role',new.role)
    else jsonb_build_object('previous_role',old.role,'role',new.role,'previous_active',old.is_active,'is_active',new.is_active) end);
  return new;
end $$;
create trigger staff_change_audit after insert or update on public.staff_profiles
for each row execute function public.audit_staff_change();
revoke all on function public.audit_staff_change() from public;

-- Only the trusted Edge Function can call this RPC. Serialize administration
-- to prevent concurrent role/status changes from bypassing actor checks.
create function public.admin_update_staff(p_actor uuid, p_target uuid, p_operation text, p_role public.app_role default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(20260913);
  if not exists (select 1 from public.staff_profiles where user_id = p_actor and is_active and role = 'SUPER_ADMIN') then
    raise exception 'Active super administrator required';
  end if;
  if p_actor = p_target then raise exception 'You cannot change your own role or account status'; end if;
  if not exists(select 1 from public.staff_profiles where user_id = p_target) then raise exception 'Account not found'; end if;
  perform set_config('app.actor_id',p_actor::text,true);
  if p_operation = 'assign_role' and p_role is not null then
    update public.staff_profiles set role = p_role, updated_at = now() where user_id = p_target and role is distinct from p_role;
  elsif p_operation in ('deactivate','reactivate') then
    update public.staff_profiles set is_active = (p_operation = 'reactivate'), updated_at = now()
    where user_id = p_target and is_active is distinct from (p_operation = 'reactivate');
  else raise exception 'Invalid operation'; end if;
end $$;
revoke all on function public.admin_update_staff(uuid,uuid,text,public.app_role) from public, anon, authenticated;
grant execute on function public.admin_update_staff(uuid,uuid,text,public.app_role) to service_role;
