-- Keep historical role values for compatibility, but allow only Admin and HR
-- accounts to remain active in the current application architecture.
-- Record the system migration atomically while the staff change trigger is
-- suspended; normal application writes keep the trigger enabled.
alter table public.staff_profiles disable trigger staff_change_audit;
insert into public.audit_logs(actor_type,action,entity_type,entity_id,metadata)
select 'SYSTEM','STAFF_ROLE_RESTRUCTURE_SUSPENDED','staff_profile',user_id::text,
  jsonb_build_object('previous_role',role::text,'previous_active',is_active,'new_active',false)
from public.staff_profiles where role not in ('SUPER_ADMIN','HR_MANAGER') and is_active;
update public.staff_profiles
set is_active = false, updated_at = now()
where role not in ('SUPER_ADMIN', 'HR_MANAGER');
alter table public.staff_profiles enable trigger staff_change_audit;

insert into public.audit_logs(actor_type,action,entity_type,metadata)
values('SYSTEM','ROLE_CATALOG_RESTRUCTURED','role',jsonb_build_object('active_roles',jsonb_build_array('SUPER_ADMIN','HR_MANAGER')));
update public.roles
set is_active = role_key in ('SUPER_ADMIN', 'HR_MANAGER'), updated_at = now();

create or replace function public.enforce_target_staff_role() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.role not in ('SUPER_ADMIN', 'HR_MANAGER') then
    raise exception 'Only Admin and HR staff roles are active';
  end if;
  return new;
end $$;

revoke all on function public.enforce_target_staff_role() from public;
drop trigger if exists enforce_target_staff_role on public.staff_profiles;
create trigger enforce_target_staff_role
before insert or update of role on public.staff_profiles
for each row execute function public.enforce_target_staff_role();
