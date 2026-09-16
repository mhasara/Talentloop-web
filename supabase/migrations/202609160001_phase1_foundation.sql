-- Phase 1 foundation: additive RBAC, departments, centralized authorization,
-- and append-only audit metadata. The legacy staff_profiles.role column remains
-- the primary role during the compatibility period.

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  slug text not null unique check (slug = lower(trim(slug)) and slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  parent_id uuid references public.departments(id),
  is_active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (parent_id is null or parent_id <> id)
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  role_key text not null unique check (role_key = upper(trim(role_key)) and role_key ~ '^[A-Z][A-Z0-9_]*$'),
  name text not null check (length(trim(name)) between 2 and 80),
  description text not null default '',
  is_system boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.permissions (
  id uuid primary key default gen_random_uuid(),
  permission_key text not null unique check (permission_key = lower(trim(permission_key)) and permission_key ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
  description text not null,
  created_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid not null references public.staff_profiles(user_id) on delete cascade,
  role_id uuid not null references public.roles(id),
  is_primary boolean not null default false,
  assignment_source text not null default 'DIRECT' check (assignment_source in ('LEGACY','DIRECT')),
  assigned_by uuid references auth.users(id),
  assigned_at timestamptz not null default now(),
  primary key (user_id, role_id)
);

create unique index user_roles_one_primary on public.user_roles(user_id) where is_primary;
create index user_roles_role_user on public.user_roles(role_id, user_id);

create table public.role_permissions (
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  granted_at timestamptz not null default now(),
  primary key (role_id, permission_id)
);

alter table public.staff_profiles add column department_id uuid references public.departments(id);
create index staff_profiles_department_active on public.staff_profiles(department_id, is_active);

insert into public.roles(role_key,name,description) values
 ('SUPER_ADMIN','Super Administrator','System administration without routine employment decisions.'),
 ('HR_MANAGER','HR Manager','Recruitment oversight, final review, offers and HR operations.'),
 ('RECRUITER','Recruiter','Day-to-day recruitment operations and candidate coordination.'),
 ('HIRING_MANAGER','Hiring Manager','Vacancy requirements, shortlisted candidate review and final-review participation.'),
 ('INTERVIEWER','Interviewer','Assigned interviews and independent scorecards only.'),
 ('EMPLOYEE','Employee','Own profile, onboarding and permitted development records.');

insert into public.permissions(permission_key,description) values
 ('admin.workspace.access','Open the administration workspace.'),
 ('admin.users.read','Read staff accounts.'),
 ('admin.users.manage','Invite, suspend and update staff accounts.'),
 ('admin.roles.manage','Manage role and permission assignments.'),
 ('admin.departments.manage','Manage departments.'),
 ('admin.configuration.manage','Manage system configuration.'),
 ('audit.read','Read security and business audit records.'),
 ('hr.workspace.access','Open the HR workspace.'),
 ('hr.capabilities.manage','Manage workforce capability requests and human decisions.'),
 ('hr.analytics.read','Read HR operational analytics.'),
 ('recruitment.workspace.access','Open the recruiter workspace.'),
 ('hiring_manager.workspace.access','Open the hiring-manager workspace.'),
 ('interviewer.workspace.access','Open the interviewer workspace.'),
 ('employee.workspace.access','Open the employee workspace.'),
 ('vacancies.read','Read authorized vacancies.'),
 ('vacancies.manage','Create and edit authorized vacancies.'),
 ('vacancies.publish','Publish, pause and close authorized vacancies.'),
 ('candidates.read','Read authorized candidate records.'),
 ('applications.read','Read authorized applications.'),
 ('applications.review.all','Review applications across HR scope.'),
 ('applications.review.assigned','Review applications assigned to the recruiter.'),
 ('applications.transition','Perform authorized human stage transitions.'),
 ('interviews.read.assigned','Read assigned interviews.'),
 ('interviews.schedule','Schedule and manage interviews.'),
 ('interviews.score','Submit a scorecard for an assigned interview.'),
 ('offers.read','Read authorized offers.'),
 ('offers.manage','Prepare and manage offers.'),
 ('offers.approve','Approve offers as an authorized human.'),
 ('analytics.recruitment.read','Read recruitment analytics.'),
 ('agents.runs.read','Read AI agent executions.'),
 ('agents.configure','Configure AI agents and prompt versions.'),
 ('notifications.read','Read own notifications.'),
 ('profile.self.read','Read own staff profile.');

-- Super administrators receive system administration permissions only. They do
-- not inherit candidate transitions, interview scoring, or offer approval.
insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r cross join public.permissions p
where r.role_key='SUPER_ADMIN' and (
 p.permission_key like 'admin.%' or p.permission_key in ('audit.read','agents.runs.read','agents.configure','notifications.read','profile.self.read')
);

insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r join (values
 ('HR_MANAGER','hr.workspace.access'),('HR_MANAGER','hr.capabilities.manage'),('HR_MANAGER','hr.analytics.read'),
 ('HR_MANAGER','vacancies.read'),('HR_MANAGER','candidates.read'),('HR_MANAGER','applications.read'),
 ('HR_MANAGER','applications.review.all'),('HR_MANAGER','applications.transition'),('HR_MANAGER','interviews.schedule'),
 ('HR_MANAGER','offers.read'),('HR_MANAGER','offers.manage'),('HR_MANAGER','offers.approve'),
 ('HR_MANAGER','analytics.recruitment.read'),('HR_MANAGER','agents.runs.read'),
 ('RECRUITER','recruitment.workspace.access'),('RECRUITER','vacancies.read'),('RECRUITER','vacancies.manage'),
 ('RECRUITER','vacancies.publish'),('RECRUITER','candidates.read'),('RECRUITER','applications.read'),
 ('RECRUITER','applications.review.assigned'),('RECRUITER','applications.transition'),
 ('RECRUITER','interviews.schedule'),('RECRUITER','offers.read'),('RECRUITER','offers.manage'),
 ('RECRUITER','analytics.recruitment.read'),('RECRUITER','agents.runs.read'),
 ('HIRING_MANAGER','hiring_manager.workspace.access'),('HIRING_MANAGER','vacancies.read'),
 ('HIRING_MANAGER','candidates.read'),('HIRING_MANAGER','applications.read'),('HIRING_MANAGER','offers.read'),
 ('INTERVIEWER','interviewer.workspace.access'),('INTERVIEWER','interviews.read.assigned'),('INTERVIEWER','interviews.score'),
 ('EMPLOYEE','employee.workspace.access')
) grant_map(role_key,permission_key) on grant_map.role_key=r.role_key
join public.permissions p on p.permission_key=grant_map.permission_key;

insert into public.role_permissions(role_id,permission_id)
select r.id,p.id from public.roles r cross join public.permissions p
where p.permission_key in ('notifications.read','profile.self.read')
on conflict do nothing;

-- Preserve any departments already created through the legacy generic admin UI.
insert into public.departments(id,name,slug,is_active,created_at,updated_at)
select c.id,c.name,
  coalesce(nullif(lower(trim(both '-' from regexp_replace(lower(trim(c.name)),'[^a-z0-9]+','-','g'))),''),'department')||'-'||substr(c.id::text,1,8),
  not c.archived,c.created_at,c.updated_at
from public.admin_configuration c where c.kind='department' and not c.archived
on conflict do nothing;

insert into public.user_roles(user_id,role_id,is_primary,assignment_source,assigned_by)
select p.user_id,r.id,true,'LEGACY',p.created_by
from public.staff_profiles p join public.roles r on r.role_key=p.role::text;

create function public.sync_primary_staff_role() returns trigger
language plpgsql security definer set search_path='' as $$
declare selected_role uuid;
begin
  select id into selected_role from public.roles where role_key=new.role::text and is_active;
  if selected_role is null then raise exception 'Active normalized role not found'; end if;
  update public.user_roles set is_primary=false where user_id=new.user_id and is_primary;
  delete from public.user_roles where user_id=new.user_id and assignment_source='LEGACY' and role_id<>selected_role;
  insert into public.user_roles(user_id,role_id,is_primary,assignment_source,assigned_by)
  values(new.user_id,selected_role,true,'LEGACY',new.created_by)
  on conflict(user_id,role_id) do update set is_primary=true,assignment_source='LEGACY',assigned_at=now();
  return new;
end $$;
revoke all on function public.sync_primary_staff_role() from public;
create trigger sync_primary_staff_role after insert or update of role on public.staff_profiles
for each row execute function public.sync_primary_staff_role();

create function public.has_role(p_role_key text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.staff_profiles profile
    join public.user_roles ur on ur.user_id=profile.user_id
    join public.roles role on role.id=ur.role_id
    where profile.user_id=auth.uid() and profile.is_active and role.is_active
      and role.role_key=upper(trim(p_role_key))
  )
$$;

create function public.has_permission(p_permission text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.staff_profiles profile
    join public.user_roles ur on ur.user_id=profile.user_id
    join public.roles role on role.id=ur.role_id and role.is_active
    join public.role_permissions rp on rp.role_id=role.id
    join public.permissions permission on permission.id=rp.permission_id
    where profile.user_id=auth.uid() and profile.is_active
      and permission.permission_key=lower(trim(p_permission))
  )
$$;

create function public.current_user_access() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'user_id',profile.user_id,
    'email',profile.email,
    'full_name',profile.full_name,
    'role',profile.role::text,
    'roles',coalesce((select jsonb_agg(role.role_key order by ur.is_primary desc,role.role_key)
      from public.user_roles ur join public.roles role on role.id=ur.role_id
      where ur.user_id=profile.user_id and role.is_active),'[]'::jsonb),
    'permissions',coalesce((select jsonb_agg(permission_key order by permission_key) from (
      select distinct permission.permission_key from public.user_roles ur
      join public.roles role on role.id=ur.role_id and role.is_active
      join public.role_permissions rp on rp.role_id=role.id
      join public.permissions permission on permission.id=rp.permission_id
      where ur.user_id=profile.user_id
    ) granted),'[]'::jsonb),
    'department',case when department.id is null then null else jsonb_build_object('id',department.id,'name',department.name,'slug',department.slug) end,
    'is_active',profile.is_active
  )
  from public.staff_profiles profile left join public.departments department on department.id=profile.department_id
  where profile.user_id=auth.uid() and profile.is_active
$$;

revoke all on function public.has_role(text),public.has_permission(text),public.current_user_access() from public,anon;
grant execute on function public.has_role(text),public.has_permission(text),public.current_user_access() to authenticated;

alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.user_roles enable row level security;
alter table public.role_permissions enable row level security;
alter table public.departments enable row level security;

revoke all on public.roles,public.permissions,public.user_roles,public.role_permissions,public.departments from anon,authenticated;
grant select on public.roles,public.permissions,public.user_roles,public.role_permissions,public.departments to authenticated;

create policy "active staff read roles" on public.roles for select to authenticated using(public.current_staff_role() is not null);
create policy "active staff read permissions" on public.permissions for select to authenticated using(public.current_staff_role() is not null);
create policy "active staff read role permissions" on public.role_permissions for select to authenticated using(public.current_staff_role() is not null);
create policy "staff read own roles or admin reads all" on public.user_roles for select to authenticated
using(user_id=auth.uid() or public.has_permission('admin.users.read'));
create policy "active staff read departments" on public.departments for select to authenticated using(public.current_staff_role() is not null);

drop policy "admin can read staff profiles" on public.staff_profiles;
create policy "authorized admin reads staff profiles" on public.staff_profiles for select to authenticated
using(public.has_permission('admin.users.read'));
drop policy "admin can read audit logs" on public.audit_logs;
create policy "authorized staff read audit logs" on public.audit_logs for select to authenticated
using(public.has_permission('audit.read'));

alter table public.audit_logs add column actor_agent_id uuid;
alter table public.audit_logs add column actor_type text not null default 'USER'
  check(actor_type in ('USER','AGENT','SYSTEM','CANDIDATE'));
alter table public.audit_logs add column old_value jsonb;
alter table public.audit_logs add column new_value jsonb;
alter table public.audit_logs add column request_id uuid;
create index audit_logs_request_idx on public.audit_logs(request_id) where request_id is not null;
create index audit_logs_agent_created_idx on public.audit_logs(actor_agent_id,created_at desc) where actor_agent_id is not null;

create or replace function public.audit_staff_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare actor uuid;
declare audit_action text;
begin
  actor:=nullif(current_setting('app.actor_id',true),'')::uuid;
  if TG_OP='INSERT' then actor:=new.created_by; end if;
  if actor is null or not exists(select 1 from public.staff_profiles where user_id=actor and is_active and role='SUPER_ADMIN') then
    raise exception 'Active super administrator required';
  end if;
  audit_action:=case
    when TG_OP='INSERT' then 'USER_INVITED'
    when old.role is distinct from new.role then 'USER_ROLE_CHANGED'
    when old.is_active is distinct from new.is_active and new.is_active then 'USER_ACTIVATED'
    when old.is_active is distinct from new.is_active then 'USER_SUSPENDED'
    else 'USER_PROFILE_UPDATED'
  end;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,old_value,new_value,metadata)
  values(actor,'USER',audit_action,'staff_profile',new.user_id::text,
    case when TG_OP='UPDATE' then to_jsonb(old) else null end,to_jsonb(new),
    jsonb_build_object('primary_role',new.role,'active',new.is_active));
  return new;
end $$;

create function public.prevent_audit_log_mutation() returns trigger
language plpgsql set search_path='' as $$
begin
  raise exception 'Audit records are append-only' using errcode='42501';
end $$;
revoke all on function public.prevent_audit_log_mutation() from public;
create trigger audit_logs_append_only before update or delete on public.audit_logs
for each row execute function public.prevent_audit_log_mutation();
