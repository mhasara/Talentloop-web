create type public.capability_urgency as enum ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
create type public.capability_status as enum ('DRAFT', 'ANALYZED', 'DECIDED', 'ARCHIVED');
create type public.capability_path as enum ('BUILD', 'MOVE', 'HIRE');
create type public.ai_run_status as enum ('RUNNING', 'NEEDS_REVIEW', 'FAILED');

create table public.capability_requests (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 3 and 160),
  business_need text not null check (char_length(trim(business_need)) between 20 and 5000),
  urgency public.capability_urgency not null default 'MEDIUM',
  target_date date,
  status public.capability_status not null default 'DRAFT',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (target_date is null or target_date >= created_at::date)
);

create table public.capability_request_skills (
  id uuid primary key default gen_random_uuid(),
  capability_request_id uuid not null references public.capability_requests(id) on delete cascade,
  skill_name text not null check (char_length(trim(skill_name)) between 2 and 100),
  required_level smallint not null check (required_level between 1 and 5),
  importance text not null check (importance in ('REQUIRED', 'PREFERRED')),
  created_at timestamptz not null default now(),
  unique (capability_request_id, skill_name)
);

create table public.capability_ai_runs (
  id uuid primary key default gen_random_uuid(),
  capability_request_id uuid not null references public.capability_requests(id) on delete cascade,
  requested_by uuid not null references auth.users(id),
  provider text not null default 'groq' check (provider = 'groq'),
  model text not null check (char_length(model) between 3 and 120),
  prompt_version text not null,
  status public.ai_run_status not null default 'RUNNING',
  output jsonb,
  safe_error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check ((status = 'RUNNING' and completed_at is null) or (status <> 'RUNNING' and completed_at is not null)),
  check (safe_error is null or char_length(safe_error) <= 500)
);

create table public.capability_decisions (
  id uuid primary key default gen_random_uuid(),
  capability_request_id uuid not null references public.capability_requests(id) on delete cascade,
  ai_run_id uuid references public.capability_ai_runs(id),
  selected_path public.capability_path not null,
  rationale text not null check (char_length(trim(rationale)) between 20 and 3000),
  decided_by uuid not null references auth.users(id),
  decided_at timestamptz not null default now()
);

create index capability_requests_hr_idx on public.capability_requests(created_by, created_at desc);
create index capability_requests_status_idx on public.capability_requests(status, updated_at desc);
create index capability_skills_request_idx on public.capability_request_skills(capability_request_id);
create index capability_ai_runs_request_idx on public.capability_ai_runs(capability_request_id, created_at desc);
create index capability_ai_runs_rate_idx on public.capability_ai_runs(requested_by, created_at desc);
create index capability_decisions_request_idx on public.capability_decisions(capability_request_id, decided_at desc);

alter table public.capability_requests enable row level security;
alter table public.capability_request_skills enable row level security;
alter table public.capability_ai_runs enable row level security;
alter table public.capability_decisions enable row level security;

grant select on public.capability_requests, public.capability_request_skills, public.capability_ai_runs, public.capability_decisions to authenticated;

create policy "hr reads capability requests" on public.capability_requests for select to authenticated
using (public.current_staff_role() = 'HR_MANAGER');
create policy "hr reads capability skills" on public.capability_request_skills for select to authenticated
using (public.current_staff_role() = 'HR_MANAGER');
create policy "hr reads capability ai runs" on public.capability_ai_runs for select to authenticated
using (public.current_staff_role() = 'HR_MANAGER');
create policy "hr reads capability decisions" on public.capability_decisions for select to authenticated
using (public.current_staff_role() = 'HR_MANAGER');

create function public.create_capability_request(
  p_title text,
  p_business_need text,
  p_urgency public.capability_urgency,
  p_target_date date,
  p_skills jsonb
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  request_id uuid;
  skill jsonb;
begin
  if actor is null or not exists (
    select 1 from public.staff_profiles where user_id = actor and is_active and role = 'HR_MANAGER'
  ) then raise exception 'Active HR access required' using errcode = '42501'; end if;
  if char_length(trim(coalesce(p_title,''))) not between 3 and 160
     or char_length(trim(coalesce(p_business_need,''))) not between 20 and 5000
     or p_urgency is null
     or (p_target_date is not null and p_target_date < current_date)
     or jsonb_typeof(p_skills) <> 'array'
     or jsonb_array_length(p_skills) not between 1 and 30
  then raise exception 'Invalid capability request'; end if;

  for skill in select value from jsonb_array_elements(p_skills)
  loop
    if jsonb_typeof(skill) <> 'object'
       or skill - array['name','level','importance'] <> '{}'::jsonb
       or char_length(trim(coalesce(skill->>'name',''))) not between 2 and 100
       or coalesce(skill->>'level','') !~ '^[1-5]$'
       or coalesce(skill->>'importance','') not in ('REQUIRED','PREFERRED')
    then raise exception 'Invalid capability skill'; end if;
  end loop;

  if exists (
    select 1 from (
      select lower(trim(value->>'name')) name from jsonb_array_elements(p_skills)
    ) names group by name having count(*) > 1
  ) then raise exception 'Capability skills must be unique'; end if;

  insert into public.capability_requests(title,business_need,urgency,target_date,created_by)
  values(trim(p_title),trim(p_business_need),p_urgency,p_target_date,actor)
  returning id into request_id;

  insert into public.capability_request_skills(capability_request_id,skill_name,required_level,importance)
  select request_id, trim(value->>'name'), (value->>'level')::smallint, value->>'importance'
  from jsonb_array_elements(p_skills);

  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  values(actor,'CAPABILITY_REQUEST_CREATED','capability_request',request_id::text,jsonb_build_object('skill_count',jsonb_array_length(p_skills)));
  return request_id;
end $$;

revoke all on function public.create_capability_request(text,text,public.capability_urgency,date,jsonb) from public, anon;
grant execute on function public.create_capability_request(text,text,public.capability_urgency,date,jsonb) to authenticated;

create function public.begin_capability_ai_run(p_actor uuid, p_request uuid, p_model text, p_prompt_version text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare run_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext(p_actor::text));
  if not exists(select 1 from public.staff_profiles where user_id=p_actor and is_active and role='HR_MANAGER')
  then raise exception 'Active HR access required' using errcode='42501'; end if;
  if not exists(select 1 from public.capability_requests where id=p_request)
  then raise exception 'Capability request not found'; end if;
  if (select count(*) from public.capability_ai_runs where requested_by=p_actor and created_at > now()-interval '1 hour') >= 10
  then raise exception 'AI hourly limit reached. Try again later'; end if;
  insert into public.capability_ai_runs(capability_request_id,requested_by,model,prompt_version)
  values(p_request,p_actor,p_model,p_prompt_version) returning id into run_id;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  values(p_actor,'CAPABILITY_AI_STARTED','capability_ai_run',run_id::text,jsonb_build_object('request_id',p_request,'model',p_model));
  return run_id;
end $$;

create function public.finish_capability_ai_run(p_actor uuid,p_run uuid,p_status public.ai_run_status,p_output jsonb,p_error text)
returns void language plpgsql security definer set search_path = '' as $$
declare request_id uuid;
begin
  if p_status not in ('NEEDS_REVIEW','FAILED') then raise exception 'Invalid completion status'; end if;
  select capability_request_id into request_id from public.capability_ai_runs
  where id=p_run and requested_by=p_actor and status='RUNNING' for update;
  if request_id is null then raise exception 'Active AI run not found'; end if;
  if p_status='NEEDS_REVIEW' and (
    jsonb_typeof(p_output) <> 'object'
    or coalesce(p_output->>'recommended_path','') not in ('BUILD','MOVE','HIRE')
    or coalesce(p_output->>'human_review_required','') <> 'true'
    or jsonb_typeof(p_output->'reasons') <> 'array'
    or jsonb_typeof(p_output->'limitations') <> 'array'
  ) then raise exception 'Invalid AI result contract'; end if;
  update public.capability_ai_runs set status=p_status,output=case when p_status='NEEDS_REVIEW' then p_output end,
    safe_error=case when p_status='FAILED' then left(coalesce(p_error,'AI processing failed'),500) end,completed_at=now()
  where id=p_run;
  if p_status='NEEDS_REVIEW' then update public.capability_requests set status='ANALYZED',updated_at=now() where id=request_id; end if;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  values(p_actor,case when p_status='NEEDS_REVIEW' then 'CAPABILITY_AI_COMPLETED' else 'CAPABILITY_AI_FAILED' end,
    'capability_ai_run',p_run::text,jsonb_build_object('request_id',request_id));
end $$;

revoke all on function public.begin_capability_ai_run(uuid,uuid,text,text) from public, anon, authenticated;
revoke all on function public.finish_capability_ai_run(uuid,uuid,public.ai_run_status,jsonb,text) from public, anon, authenticated;
grant execute on function public.begin_capability_ai_run(uuid,uuid,text,text) to service_role;
grant execute on function public.finish_capability_ai_run(uuid,uuid,public.ai_run_status,jsonb,text) to service_role;

create function public.record_capability_decision(p_request uuid,p_run uuid,p_path public.capability_path,p_rationale text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor uuid:=auth.uid(); decision_id uuid;
begin
  if actor is null or not exists(select 1 from public.staff_profiles where user_id=actor and is_active and role='HR_MANAGER')
  then raise exception 'Active HR access required' using errcode='42501'; end if;
  if char_length(trim(coalesce(p_rationale,''))) not between 20 and 3000 then raise exception 'Decision rationale must contain 20 to 3000 characters'; end if;
  if not exists(select 1 from public.capability_requests where id=p_request) then raise exception 'Capability request not found'; end if;
  if p_run is not null and not exists(select 1 from public.capability_ai_runs where id=p_run and capability_request_id=p_request and status='NEEDS_REVIEW')
  then raise exception 'Reviewed AI analysis not found'; end if;
  insert into public.capability_decisions(capability_request_id,ai_run_id,selected_path,rationale,decided_by)
  values(p_request,p_run,p_path,trim(p_rationale),actor) returning id into decision_id;
  update public.capability_requests set status='DECIDED',updated_at=now() where id=p_request;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  values(actor,'CAPABILITY_HUMAN_DECISION_RECORDED','capability_request',p_request::text,jsonb_build_object('path',p_path,'ai_run_id',p_run));
  return decision_id;
end $$;

revoke all on function public.record_capability_decision(uuid,uuid,public.capability_path,text) from public, anon;
grant execute on function public.record_capability_decision(uuid,uuid,public.capability_path,text) to authenticated;
