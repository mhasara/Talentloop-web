-- Configuration only: these policies do not execute automation or delete records.
create table public.admin_configuration (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('department','workflow','automation','retention','agent')),
  name text not null check (length(trim(name)) between 2 and 120),
  description text not null default '' check (length(description) <= 2000),
  settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object'),
  archived boolean not null default false,
  version integer not null default 1,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index admin_configuration_name on public.admin_configuration(kind,lower(trim(name))) where not archived;
create index admin_configuration_listing on public.admin_configuration(kind,archived,updated_at desc,id);
alter table public.admin_configuration enable row level security;
revoke all on public.admin_configuration from anon, authenticated;
grant select on public.admin_configuration to authenticated;
create policy "active admin reads configuration" on public.admin_configuration for select to authenticated
using (public.current_staff_role() = 'SUPER_ADMIN');

create function public.save_admin_configuration(
  p_kind text, p_name text, p_description text, p_settings jsonb,
  p_id uuid default null, p_version integer default null, p_archived boolean default false
) returns public.admin_configuration language plpgsql security definer set search_path = '' as $$
declare result public.admin_configuration; previous public.admin_configuration; item jsonb;
begin
  -- Serialize against staff suspension/demotion as well as configuration writes.
  perform pg_advisory_xact_lock(20260913);
  if public.current_staff_role() is distinct from 'SUPER_ADMIN'::public.app_role then
    raise exception 'Active super administrator required' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('department','workflow','automation','retention','agent')
     or p_name is null or length(trim(p_name)) not between 2 and 120
     or p_description is null or length(p_description) > 2000
     or p_settings is null or jsonb_typeof(p_settings) <> 'object' or p_archived is null then
    raise exception 'Invalid configuration';
  end if;
  if p_kind = 'department' then
    if p_settings <> '{}'::jsonb then raise exception 'Department settings must be empty'; end if;
  elsif p_kind = 'workflow' then
    if p_settings - 'stages' <> '{}'::jsonb or jsonb_typeof(p_settings->'stages') is distinct from 'array' then raise exception 'Workflow stages required'; end if;
    if jsonb_array_length(p_settings->'stages') not between 2 and 12 then raise exception 'Use 2 to 12 stages'; end if;
    for item in select value from jsonb_array_elements(p_settings->'stages') loop
      if jsonb_typeof(item) <> 'object' or item - array['name','days'] <> '{}'::jsonb
        or jsonb_typeof(item->'name') is distinct from 'string' or length(trim(item->>'name')) not between 2 and 80
        or jsonb_typeof(item->'days') is distinct from 'number' or (item->>'days') !~ '^[0-9]+$'
        or (item->>'days')::numeric not between 1 and 365 then raise exception 'Invalid stage name or deadline'; end if;
    end loop;
    if (select count(*) <> count(distinct lower(trim(value->>'name'))) from jsonb_array_elements(p_settings->'stages')) then raise exception 'Stage names must be unique'; end if;
  elsif p_kind = 'automation' then
    if p_settings - array['trigger','after_days','action'] <> '{}'::jsonb
      or coalesce(p_settings->>'trigger','') not in ('stage_overdue','feedback_missing','offer_pending','retention_due')
      or coalesce(p_settings->>'action','') not in ('create_task','notify_owner','escalate_hr')
      or jsonb_typeof(p_settings->'after_days') is distinct from 'number'
      or (p_settings->>'after_days') !~ '^[0-9]+$' or (p_settings->>'after_days')::numeric not between 1 and 365 then
      raise exception 'Invalid trigger, condition or action';
    end if;
  elsif p_kind = 'retention' then
    if p_settings - array['domain','days'] <> '{}'::jsonb
      or coalesce(p_settings->>'domain','') not in ('candidate','talent_pool','audit')
      or jsonb_typeof(p_settings->'days') is distinct from 'number' or (p_settings->>'days') !~ '^[0-9]+$'
      or (p_settings->>'days')::numeric not between 30 and 3650 then raise exception 'Invalid retention policy'; end if;
  elsif p_kind = 'agent' then
    if p_settings - array['task','human_review'] <> '{}'::jsonb
      or coalesce(p_settings->>'task','') not in ('resume_analysis','matching','interview_questions','feedback_summary')
      or p_settings->'human_review' is distinct from 'true'::jsonb then raise exception 'Supported task and human review required'; end if;
  end if;
  if p_id is null then
    if p_archived or p_version is not null then raise exception 'Invalid new configuration state'; end if;
    insert into public.admin_configuration(kind,name,description,settings,created_by)
      values(p_kind,trim(p_name),trim(p_description),p_settings,auth.uid()) returning * into result;
  else
    select * into previous from public.admin_configuration where id = p_id for update;
    if not found then raise exception 'Configuration not found'; end if;
    if previous.kind <> p_kind then raise exception 'Configuration type cannot change'; end if;
    if p_version is distinct from previous.version then raise exception 'This record changed. Refresh before saving.' using errcode = '40001'; end if;
    update public.admin_configuration set name=trim(p_name),description=trim(p_description),settings=p_settings,
      archived=p_archived,version=version+1,updated_at=now() where id=p_id returning * into result;
  end if;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(auth.uid(),case when p_id is null then 'CONFIG_CREATED' when p_archived then 'CONFIG_ARCHIVED' else 'CONFIG_UPDATED' end,
      p_kind,result.id::text,jsonb_build_object('before',to_jsonb(previous),'after',to_jsonb(result)));
  return result;
end $$;
revoke all on function public.save_admin_configuration(text,text,text,jsonb,uuid,integer,boolean) from public,anon;
grant execute on function public.save_admin_configuration(text,text,text,jsonb,uuid,integer,boolean) to authenticated;

-- Until a verified candidate-to-employee handoff exists, block generic employee provisioning.
create function public.guard_employee_provisioning() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.role = 'EMPLOYEE' and (TG_OP = 'INSERT' or old.role is distinct from new.role) then
    raise exception 'Employee access requires a verified hiring handoff, which is not available yet';
  end if;
  return new;
end $$;
create trigger guard_employee_provisioning before insert or update of role on public.staff_profiles
for each row execute function public.guard_employee_provisioning();
revoke all on function public.guard_employee_provisioning() from public;
