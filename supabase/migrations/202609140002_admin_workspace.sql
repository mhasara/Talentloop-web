-- Shared UI/server form contracts; changes are migration controlled.
create table public.admin_form_schemas(kind text primary key, definition jsonb not null);
alter table public.admin_form_schemas enable row level security;
revoke all on public.admin_form_schemas from anon,authenticated;
grant select on public.admin_form_schemas to authenticated;
create policy "admin reads form schemas" on public.admin_form_schemas for select to authenticated using (public.current_staff_role()='SUPER_ADMIN');
insert into public.admin_form_schemas values
('interview', '{"kind":"interview","title":"Interview Templates","path":"/admin/interview-templates","description":"Maintain structured questions and scoring guidance for human interviewers.","fields":[{"key":"questions","label":"Questions (one per line)","type":"textarea","min":10,"max":8000,"default":"Describe a relevant project and your contribution."},{"key":"rubric","label":"Scoring rubric","type":"textarea","min":10,"max":4000,"default":"1: insufficient evidence; 3: meets requirements; 5: strong evidence."},{"key":"duration_minutes","label":"Duration in minutes","type":"number","min":15,"max":240,"default":45}]}'::jsonb),
('status', '{"kind":"status","title":"Statuses","path":"/admin/statuses","description":"Define recruitment status labels and whether they represent a human decision checkpoint.","fields":[{"key":"category","label":"Category","type":"select","options":["in_progress","on_hold","human_decision","completed"],"default":"in_progress"},{"key":"candidate_label","label":"Public-facing label","type":"text","min":2,"max":100,"default":"Under review"},{"key":"sort_order","label":"Display order","type":"number","min":0,"max":999,"default":10}]}'::jsonb),
('sla', '{"kind":"sla","title":"SLA Rules","path":"/admin/sla","description":"Define ownership and escalation deadlines for recruitment service levels.","fields":[{"key":"event","label":"Event","type":"select","options":["stage_overdue","feedback_missing","offer_pending","retention_due"],"default":"feedback_missing"},{"key":"deadline_hours","label":"Deadline in hours","type":"number","min":1,"max":8760,"default":48},{"key":"owner_role","label":"Responsible role","type":"select","options":["SUPER_ADMIN","HR_MANAGER","RECRUITER","HIRING_MANAGER","INTERVIEWER"],"default":"RECRUITER"},{"key":"escalation_hours","label":"Escalate after additional hours","type":"number","min":1,"max":8760,"default":24}]}'::jsonb),
('notification_template', '{"kind":"notification_template","title":"Notification Templates","path":"/admin/notification-templates","description":"Prepare internal notification wording. Templates are never sent merely by saving them.","fields":[{"key":"subject","label":"Subject","type":"text","min":2,"max":160,"default":"Action required"},{"key":"body","label":"Message","type":"textarea","min":2,"max":2000,"default":"Please review your assigned recruitment task."},{"key":"category","label":"Category","type":"select","options":["task","reminder","security","information"],"default":"reminder"}]}'::jsonb),
('agent_runtime', '{"kind":"agent_runtime","title":"Agent Configuration","path":"/admin/agent-configuration","description":"Configure agent availability and execution limits. Human review is mandatory.","fields":[{"key":"task","label":"Task","type":"select","options":["resume_analysis","matching","interview_questions","feedback_summary"],"default":"resume_analysis"},{"key":"enabled","label":"Enable execution","type":"boolean","default":false},{"key":"provider","label":"Provider","type":"select","options":["disabled","openai"],"default":"disabled"},{"key":"model","label":"Model identifier","type":"text","min":2,"max":100,"default":"gpt-4.1-mini"},{"key":"max_output_tokens","label":"Maximum output tokens","type":"number","min":100,"max":4000,"default":1000},{"key":"human_review","label":"Human review required","type":"boolean","default":true}]}'::jsonb),
('integration', '{"kind":"integration","title":"Integrations","path":"/admin/integrations","description":"Maintain integration ownership and check supported service readiness. Credentials stay in Supabase secrets.","fields":[{"key":"provider","label":"Service","type":"select","options":["supabase","openai","smtp","google_calendar","microsoft_calendar"],"default":"supabase"},{"key":"owner","label":"Integration owner","type":"text","min":2,"max":120,"default":"HR administration"},{"key":"enabled","label":"Enabled by administrator","type":"boolean","default":false}]}'::jsonb),
('consent_policy', '{"kind":"consent_policy","title":"Consent Policies","path":"/admin/consent-policies","description":"Version the exact consent statement before recording evidence of a person''s choice.","fields":[{"key":"purpose","label":"Purpose","type":"select","options":["recruitment","talent_pool","staff_documents"],"default":"recruitment"},{"key":"statement","label":"Consent statement","type":"textarea","min":20,"max":8000,"default":"I consent to processing the information described in this policy for the stated purpose."},{"key":"valid_days","label":"Validity in days","type":"number","min":1,"max":3650,"default":365}]}'::jsonb),
('system', '{"kind":"system","title":"System Settings","path":"/admin/settings","description":"Manage organization display preferences. Authentication security remains enforced by Supabase and database policies.","singleton":true,"fields":[{"key":"organization_name","label":"Organization name","type":"text","min":2,"max":120,"default":"Recruitment System"},{"key":"timezone","label":"Time zone","type":"select","options":["Asia/Colombo","UTC","Asia/Kolkata","Europe/London","America/New_York","Asia/Singapore"],"default":"Asia/Colombo"},{"key":"support_email","label":"Support email","type":"text","min":5,"max":254,"default":"hr@example.com"},{"key":"date_format","label":"Date format","type":"select","options":["en-GB","en-US"],"default":"en-GB"}]}'::jsonb);
alter table public.admin_configuration drop constraint admin_configuration_kind_check;
alter table public.admin_configuration add constraint admin_configuration_kind_check check(kind in ('department','workflow','automation','retention','agent','interview','status','sla','notification_template','agent_runtime','integration','consent_policy','system'));
create unique index admin_system_singleton on public.admin_configuration(kind) where kind='system' and not archived;
create unique index admin_agent_task on public.admin_configuration((settings->>'task')) where kind='agent_runtime' and not archived;

create function public.require_admin() returns uuid language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(20260913);
  if public.current_staff_role() is distinct from 'SUPER_ADMIN'::public.app_role then raise exception 'Active super administrator required' using errcode='42501'; end if;
  return auth.uid();
end $$;
revoke all on function public.require_admin() from public,anon;
grant execute on function public.require_admin() to authenticated;

alter function public.save_admin_configuration(text,text,text,jsonb,uuid,integer,boolean) rename to save_admin_configuration_v1;
revoke all on function public.save_admin_configuration_v1(text,text,text,jsonb,uuid,integer,boolean) from public,anon,authenticated;
create function public.save_admin_configuration(p_kind text,p_name text,p_description text,p_settings jsonb,p_id uuid default null,p_version integer default null,p_archived boolean default false)
returns public.admin_configuration language plpgsql security definer set search_path='' as $$
declare actor uuid; schema_doc jsonb; field jsonb; val jsonb; allowed text[]; previous public.admin_configuration; result public.admin_configuration;
begin
  actor:=public.require_admin();
  if p_kind in ('department','workflow','automation','retention','agent') then
    return public.save_admin_configuration_v1(p_kind,p_name,p_description,p_settings,p_id,p_version,p_archived);
  end if;
  select definition into schema_doc from public.admin_form_schemas where kind=p_kind;
  if schema_doc is null or p_name is null or length(trim(p_name)) not between 2 and 120 or p_description is null or length(p_description)>2000
    or jsonb_typeof(p_settings) is distinct from 'object' or p_archived is null then raise exception 'Invalid configuration'; end if;
  select array_agg(value->>'key') into allowed from jsonb_array_elements(schema_doc->'fields');
  if p_settings-allowed <> '{}'::jsonb then raise exception 'Unknown settings are not accepted'; end if;
  for field in select value from jsonb_array_elements(schema_doc->'fields') loop
    val:=p_settings->(field->>'key');
    if val is null or val='null'::jsonb then raise exception 'Missing field: %',field->>'label'; end if;
    if field->>'type'='boolean' then
      if jsonb_typeof(val)<>'boolean' then raise exception 'Invalid boolean'; end if;
    elsif field->>'type'='number' then
      if jsonb_typeof(val)<>'number' or val::text !~ '^[0-9]+$' then raise exception 'Whole number required'; end if;
      if val::text::numeric not between (field->>'min')::numeric and (field->>'max')::numeric then raise exception 'Number out of range'; end if;
    elsif field->>'type'='select' then
      if jsonb_typeof(val)<>'string' or not (field->'options' @> jsonb_build_array(val)) then raise exception 'Invalid selection'; end if;
    else
      if jsonb_typeof(val)<>'string' or length(trim(p_settings->>(field->>'key'))) not between (field->>'min')::int and (field->>'max')::int then raise exception 'Invalid field: %',field->>'label'; end if;
    end if;
  end loop;
  if p_kind='agent_runtime' and (p_settings->'human_review'<>'true'::jsonb or (p_settings->'enabled'='true'::jsonb and p_settings->>'provider'='disabled')) then raise exception 'Enabled agents require a provider and human review'; end if;
  if p_kind='system' and p_settings->>'support_email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Valid support email required'; end if;
  if p_id is null then
    if p_archived or p_version is not null then raise exception 'Invalid new record state'; end if;
    insert into public.admin_configuration(kind,name,description,settings,created_by) values(p_kind,trim(p_name),trim(p_description),p_settings,actor) returning * into result;
  else
    select * into previous from public.admin_configuration where id=p_id for update;
    if not found or previous.kind<>p_kind then raise exception 'Configuration not found'; end if;
    if previous.version is distinct from p_version then raise exception 'This record changed. Refresh and reopen before saving.' using errcode='40001'; end if;
    update public.admin_configuration set name=trim(p_name),description=trim(p_description),settings=p_settings,archived=p_archived,version=version+1,updated_at=now() where id=p_id returning * into result;
  end if;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) values(actor,case when p_id is null then 'CONFIG_CREATED' when p_archived then 'CONFIG_ARCHIVED' else 'CONFIG_UPDATED' end,p_kind,result.id::text,jsonb_build_object('before',to_jsonb(previous),'after',to_jsonb(result)));
  return result;
end $$;
revoke all on function public.save_admin_configuration(text,text,text,jsonb,uuid,integer,boolean) from public,anon;
grant execute on function public.save_admin_configuration(text,text,text,jsonb,uuid,integer,boolean) to authenticated;

create table public.admin_notifications(
 id uuid primary key default gen_random_uuid(),recipient_id uuid not null references public.staff_profiles(user_id),
 title text not null check(length(title) between 2 and 160),body text not null check(length(body) between 2 and 2000),
 category text not null check(category in ('task','reminder','security','information')),read_at timestamptz,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now()
);
create index admin_notifications_recipient on public.admin_notifications(recipient_id,created_at desc,id);
create table public.admin_consent_records(
 id uuid primary key default gen_random_uuid(),subject_reference text check(length(subject_reference) between 2 and 200),
 policy_id uuid not null references public.admin_configuration(id),policy_version integer not null,policy_snapshot jsonb not null,
 evidence text not null check(length(evidence) between 5 and 2000),status text not null default 'granted' check(status in ('granted','withdrawn','anonymized')),
 expires_at timestamptz not null,legal_hold boolean not null default false,created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index admin_consent_expiry on public.admin_consent_records(expires_at,id) where status<>'anonymized';
create table public.admin_files(
 id uuid primary key default gen_random_uuid(),name text not null check(length(name) between 1 and 200),
 storage_path text not null unique,mime_type text not null check(mime_type in ('application/pdf','image/png','image/jpeg','text/plain')),
 size_bytes bigint not null check(size_bytes between 1 and 10485760),status text not null default 'pending' check(status in ('pending','available','failed','archived')),
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now()
);
create table public.admin_runs(
 id uuid primary key default gen_random_uuid(),kind text not null check(kind in ('agent','automation','retention','integration')),
 config_id uuid references public.admin_configuration(id),status text not null default 'running' check(status in ('running','succeeded','failed','needs_review')),
 request_key uuid not null unique,input jsonb not null default '{}',output jsonb not null default '{}',error text,
 created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),finished_at timestamptz,
 parent_id uuid references public.admin_runs(id)
);
create index admin_runs_listing on public.admin_runs(kind,status,created_at desc,id);
-- All mutations use validated functions. Recipients can read only their own notifications.
do $$ declare t text; begin
 foreach t in array array['admin_notifications','admin_consent_records','admin_files','admin_runs'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy "admin reads" on public.%I for select to authenticated using (public.current_staff_role()=''SUPER_ADMIN'')',t);
 end loop;
end $$;
create policy "recipient reads notifications" on public.admin_notifications for select to authenticated using(recipient_id=auth.uid() and public.current_staff_role() is not null);

create function public.admin_action(p_operation text,p_data jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid; new_id uuid; config public.admin_configuration; consent public.admin_consent_records; recipient uuid; payload jsonb; file_row public.admin_files;
begin
 if p_operation='read_notification' then
  if public.current_staff_role() is null then raise exception 'Active staff required' using errcode='42501'; end if;
  update public.admin_notifications set read_at=coalesce(read_at,now()) where id=(p_data->>'id')::uuid and recipient_id=auth.uid() returning id into new_id;
  if new_id is null then raise exception 'Notification not found'; end if;
  return jsonb_build_object('id',new_id);
 end if;
 actor:=public.require_admin();
 if jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid request'; end if;
 if p_operation='notify' then
  recipient:=(p_data->>'recipient_id')::uuid;
  if not exists(select 1 from public.staff_profiles where user_id=recipient and is_active) then raise exception 'Active recipient required'; end if;
  insert into public.admin_notifications(recipient_id,title,body,category,created_by) values(recipient,p_data->>'title',p_data->>'body',p_data->>'category',actor) returning id into new_id;
 elsif p_operation='record_consent' then
  select * into config from public.admin_configuration where id=(p_data->>'policy_id')::uuid and kind='consent_policy' and not archived;
  if not found or p_data->'attested' is distinct from 'true'::jsonb then raise exception 'Active policy and evidence attestation required'; end if;
  if nullif(trim(p_data->>'subject_reference'),'') is null then raise exception 'Subject reference required'; end if;
  insert into public.admin_consent_records(subject_reference,policy_id,policy_version,policy_snapshot,evidence,expires_at,created_by)
   values(trim(p_data->>'subject_reference'),config.id,config.version,config.settings,p_data->>'evidence',now()+make_interval(days=>(config.settings->>'valid_days')::int),actor) returning id into new_id;
 elsif p_operation in ('withdraw_consent','hold_consent','release_consent','anonymize_consent') then
  select * into consent from public.admin_consent_records where id=(p_data->>'id')::uuid for update;
  if not found or consent.status='anonymized' then raise exception 'Consent record unavailable'; end if;
  if length(trim(coalesce(p_data->>'reason',''))) not between 5 and 500 then raise exception 'Reason required (5 to 500 characters)'; end if;
  if p_operation='anonymize_consent' then
   if consent.legal_hold or consent.expires_at>now() then raise exception 'Only expired records without a legal hold may be anonymized'; end if;
   update public.admin_consent_records set subject_reference=null,evidence='Removed under retention review',status='anonymized',updated_at=now() where id=consent.id;
  elsif p_operation='withdraw_consent' then update public.admin_consent_records set status='withdrawn',updated_at=now() where id=consent.id;
  else update public.admin_consent_records set legal_hold=(p_operation='hold_consent'),updated_at=now() where id=consent.id;
  end if;
  new_id:=consent.id;
 elsif p_operation='archive_file' then
  update public.admin_files set status='archived' where id=(p_data->>'id')::uuid and status='available' returning id into new_id;
  if new_id is null then raise exception 'Available file required'; end if;
 elsif p_operation='restore_file' then
  update public.admin_files set status='available' where id=(p_data->>'id')::uuid and status='archived' returning id into new_id;
  if new_id is null then raise exception 'Archived file required'; end if;
 else raise exception 'Unsupported operation';
 end if;
 -- Do not copy subject identifiers, consent evidence, notification text or file content into immutable audit history.
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
 values(actor,upper(p_operation),'admin_operation',new_id::text,jsonb_build_object('reason',case when p_operation like '%consent' and p_operation<>'record_consent' then p_data->>'reason' else null end));
 return jsonb_build_object('id',new_id);
end $$;
revoke all on function public.admin_action(text,jsonb) from public,anon;
grant execute on function public.admin_action(text,jsonb) to authenticated;

create function public.begin_admin_run(p_kind text,p_config uuid,p_input jsonb,p_key uuid,p_parent uuid default null)
returns public.admin_runs language plpgsql security definer set search_path='' as $$
declare actor uuid; result public.admin_runs;
begin
 actor:=public.require_admin();
 if p_kind is null or p_kind not in ('agent','automation','retention','integration') or p_key is null or jsonb_typeof(p_input) is distinct from 'object' or length(p_input::text)>14000 then raise exception 'Invalid run request'; end if;
 if p_config is not null and not exists(select 1 from public.admin_configuration where id=p_config and not archived and kind=case when p_kind='agent' then 'agent_runtime' else p_kind end) then raise exception 'Active configuration required'; end if;
 if p_kind in ('agent','integration') and p_config is null then raise exception 'Configuration required'; end if;
 if p_parent is not null and not exists(select 1 from public.admin_runs where id=p_parent and kind=p_kind and status='failed') then raise exception 'Only failed runs can be retried'; end if;
 select * into result from public.admin_runs where request_key=p_key;
 if found then
  if result.created_by<>actor or result.kind<>p_kind or result.config_id is distinct from p_config or result.input<>p_input then raise exception 'Idempotency key already used'; end if;
  return result;
 end if;
 if (select count(*) from public.admin_runs where created_by=actor and created_at>now()-interval '1 minute')>=10 then raise exception 'Run limit reached. Try again in a minute.'; end if;
 insert into public.admin_runs(kind,config_id,input,request_key,created_by,parent_id) values(p_kind,p_config,p_input,p_key,actor,p_parent) returning * into result;
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id) values(actor,'RUN_STARTED',p_kind,result.id::text);
 return result;
end $$;
revoke all on function public.begin_admin_run(text,uuid,jsonb,uuid,uuid) from public,anon,authenticated;
grant execute on function public.begin_admin_run(text,uuid,jsonb,uuid,uuid) to service_role;
-- Edge uses a verified actor, passed separately from the untrusted request body.
create function public.start_admin_run(p_actor uuid,p_kind text,p_config uuid,p_input jsonb,p_key uuid,p_parent uuid default null)
returns public.admin_runs language plpgsql security definer set search_path='' as $$
begin
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 return public.begin_admin_run(p_kind,p_config,p_input,p_key,p_parent);
end $$;
revoke all on function public.start_admin_run(uuid,text,uuid,jsonb,uuid,uuid) from public,anon,authenticated;
grant execute on function public.start_admin_run(uuid,text,uuid,jsonb,uuid,uuid) to service_role;
create function public.finish_admin_run(p_actor uuid,p_id uuid,p_status text,p_output jsonb,p_error text default null)
returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(20260913);
 if not exists(select 1 from public.staff_profiles where user_id=p_actor and is_active and role='SUPER_ADMIN') then raise exception 'Active admin required'; end if;
 if p_status not in ('succeeded','failed','needs_review') or p_status is null or jsonb_typeof(p_output) is distinct from 'object' or length(p_output::text)>40000 or length(coalesce(p_error,''))>1000 then raise exception 'Invalid run result'; end if;
 update public.admin_runs set status=p_status,output=p_output,error=p_error,finished_at=now() where id=p_id and created_by=p_actor and status='running';
 if not found then raise exception 'Running job not found'; end if;
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) values(p_actor,'RUN_FINISHED','admin_run',p_id::text,jsonb_build_object('status',p_status));
end $$;
revoke all on function public.finish_admin_run(uuid,uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.finish_admin_run(uuid,uuid,text,jsonb,text) to service_role;

create function public.admin_access_activity(p_page integer default 0)
returns table(id uuid,created_at timestamptz,action text,actor text) language plpgsql security definer set search_path='' as $$
begin
 perform public.require_admin();
 if p_page is null or p_page not between 0 and 10000 then raise exception 'Invalid page'; end if;
 return query select a.id,a.created_at,a.payload->>'action',a.payload->>'actor_id' from auth.audit_log_entries a order by a.created_at desc,a.id limit 50 offset p_page*50;
end $$;
revoke all on function public.admin_access_activity(integer) from public,anon;
grant execute on function public.admin_access_activity(integer) to authenticated;

create function public.admin_display_settings() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if public.current_staff_role() is null then raise exception 'Active staff required'; end if;
 return (select settings from public.admin_configuration where kind='system' and not archived limit 1);
end $$;
revoke all on function public.admin_display_settings() from public,anon;
grant execute on function public.admin_display_settings() to authenticated;

-- Authenticated clients cannot reach Storage directly: all file operations use the trusted Edge Function.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('admin-private','admin-private',false,10485760,array['application/pdf','image/png','image/jpeg','text/plain']);
grant select,insert,update on public.admin_files to service_role;
grant select on public.admin_configuration,public.admin_consent_records,public.admin_runs,public.admin_notifications to service_role;
grant insert on public.audit_logs to service_role;

alter table public.admin_runs add column claimed_at timestamptz;
create function public.claim_admin_run(p_id uuid,p_actor uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update public.admin_runs set claimed_at=now() where id=p_id and created_by=p_actor and status='running' and claimed_at is null;
 return found;
end $$;
revoke all on function public.claim_admin_run(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_admin_run(uuid,uuid) to service_role;
