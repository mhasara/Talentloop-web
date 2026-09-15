create type public.hr_policy_status as enum ('DRAFT','ACTIVE','RETIRED');
create type public.hr_approval_status as enum ('PENDING','APPROVED','CHANGES_REQUESTED','REJECTED');
create type public.pipeline_status as enum ('OPEN','ON_HOLD','FILLED','CANCELLED');

create table public.hr_policies(
 id uuid primary key default gen_random_uuid(),title text not null check(length(trim(title)) between 3 and 160),
 category text not null check(category in ('RECRUITMENT','INTERVIEW','OFFER','EQUALITY','PRIVACY','ONBOARDING')),
 content text not null check(length(trim(content)) between 30 and 12000),status public.hr_policy_status not null default 'DRAFT',
 version integer not null default 1 check(version>0),effective_from date,created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 check(status<>'ACTIVE' or effective_from is not null)
);
create index hr_policies_listing on public.hr_policies(status,updated_at desc,id);

create table public.hr_approval_requests(
 id uuid primary key default gen_random_uuid(),subject_type text not null check(subject_type in ('WORKFLOW','ROLE_REQUIREMENT','CAPABILITY_REQUEST','OFFER_EXCEPTION')),
 subject_id uuid,title text not null check(length(trim(title)) between 3 and 160),summary text not null check(length(trim(summary)) between 20 and 4000),
 status public.hr_approval_status not null default 'PENDING',submitted_by uuid not null references auth.users(id),submitted_at timestamptz not null default now(),
 decided_by uuid references auth.users(id),decided_at timestamptz,decision_rationale text check(decision_rationale is null or length(trim(decision_rationale)) between 20 and 3000),
 check((status='PENDING' and decided_by is null and decided_at is null and decision_rationale is null) or (status<>'PENDING' and decided_by is not null and decided_at is not null and decision_rationale is not null))
);
create index hr_approvals_queue on public.hr_approval_requests(status,submitted_at,id);

create table public.recruitment_pipeline_cases(
 id uuid primary key default gen_random_uuid(),reference text not null unique check(reference ~ '^REC-[A-Z0-9]{8,20}$'),
 role_title text not null check(length(trim(role_title)) between 2 and 160),department text not null check(length(trim(department)) between 2 and 120),
 stage text not null check(length(trim(stage)) between 2 and 100),status public.pipeline_status not null default 'OPEN',
 open_positions smallint not null default 1 check(open_positions between 1 and 999),candidate_count integer not null default 0 check(candidate_count>=0),
 stage_entered_at timestamptz not null default now(),sla_due_at timestamptz,opened_at timestamptz not null default now(),filled_at timestamptz,
 owner_id uuid not null references public.staff_profiles(user_id),created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 check((status='FILLED' and filled_at is not null) or (status<>'FILLED' and filled_at is null))
);
create index pipeline_health on public.recruitment_pipeline_cases(status,sla_due_at,stage_entered_at,id);
create index pipeline_owner on public.recruitment_pipeline_cases(owner_id,status,updated_at desc);

create table public.hr_ai_insight_runs(
 id uuid primary key default gen_random_uuid(),requested_by uuid not null references auth.users(id),provider text not null default 'groq' check(provider='groq'),
 model text not null,prompt_version text not null,status public.ai_run_status not null default 'RUNNING',input_snapshot jsonb not null,
 output jsonb,safe_error text,created_at timestamptz not null default now(),completed_at timestamptz,
 check((status='RUNNING' and completed_at is null) or (status<>'RUNNING' and completed_at is not null))
);
create index hr_ai_insight_rate on public.hr_ai_insight_runs(requested_by,created_at desc);

do $$ declare t text; begin foreach t in array array['hr_policies','hr_approval_requests','recruitment_pipeline_cases','hr_ai_insight_runs'] loop execute format('alter table public.%I enable row level security',t); execute format('revoke all on public.%I from anon,authenticated',t); execute format('grant select on public.%I to authenticated',t); end loop; end $$;
create policy "hr reads policies" on public.hr_policies for select to authenticated using(public.current_staff_role()='HR_MANAGER');
create policy "hr reads approvals" on public.hr_approval_requests for select to authenticated using(public.current_staff_role()='HR_MANAGER' or submitted_by=auth.uid());
create policy "hr and recruiters read pipeline" on public.recruitment_pipeline_cases for select to authenticated using(public.current_staff_role()='HR_MANAGER' or (public.current_staff_role()='RECRUITER' and owner_id=auth.uid()));
create policy "hr reads insights" on public.hr_ai_insight_runs for select to authenticated using(public.current_staff_role()='HR_MANAGER');

create function public.require_hr() returns uuid language plpgsql security definer set search_path='' as $$ begin perform pg_advisory_xact_lock(20260915); if public.current_staff_role() is distinct from 'HR_MANAGER'::public.app_role then raise exception 'Active HR access required' using errcode='42501'; end if; return auth.uid(); end $$;
revoke all on function public.require_hr() from public,anon; grant execute on function public.require_hr() to authenticated;

create function public.save_hr_policy(p_title text,p_category text,p_content text,p_status public.hr_policy_status,p_effective date,p_id uuid default null,p_version integer default null)
returns public.hr_policies language plpgsql security definer set search_path='' as $$ declare actor uuid; previous public.hr_policies; result public.hr_policies; begin
 actor:=public.require_hr(); if length(trim(coalesce(p_title,''))) not between 3 and 160 or p_category not in ('RECRUITMENT','INTERVIEW','OFFER','EQUALITY','PRIVACY','ONBOARDING') or length(trim(coalesce(p_content,''))) not between 30 and 12000 or (p_status='ACTIVE' and p_effective is null) then raise exception 'Invalid policy'; end if;
 if p_id is null then if p_version is not null then raise exception 'Invalid new policy version'; end if; insert into public.hr_policies(title,category,content,status,effective_from,created_by) values(trim(p_title),p_category,trim(p_content),p_status,p_effective,actor) returning * into result;
 else select * into previous from public.hr_policies where id=p_id for update; if not found then raise exception 'Policy not found'; end if; if previous.version is distinct from p_version then raise exception 'Policy changed. Refresh before saving.' using errcode='40001'; end if; update public.hr_policies set title=trim(p_title),category=p_category,content=trim(p_content),status=p_status,effective_from=p_effective,version=version+1,updated_at=now() where id=p_id returning * into result; end if;
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) values(actor,case when p_id is null then 'HR_POLICY_CREATED' else 'HR_POLICY_UPDATED' end,'hr_policy',result.id::text,jsonb_build_object('before',to_jsonb(previous),'after',to_jsonb(result))); return result; end $$;
revoke all on function public.save_hr_policy(text,text,text,public.hr_policy_status,date,uuid,integer) from public,anon; grant execute on function public.save_hr_policy(text,text,text,public.hr_policy_status,date,uuid,integer) to authenticated;

create function public.submit_hr_approval(p_type text,p_subject uuid,p_title text,p_summary text) returns uuid language plpgsql security definer set search_path='' as $$ declare actor uuid:=auth.uid(); result uuid; begin
 if public.current_staff_role() not in ('SUPER_ADMIN','RECRUITER','HIRING_MANAGER') then raise exception 'Authorized submitter required' using errcode='42501'; end if;
 if p_type not in ('WORKFLOW','ROLE_REQUIREMENT','CAPABILITY_REQUEST','OFFER_EXCEPTION') or length(trim(coalesce(p_title,''))) not between 3 and 160 or length(trim(coalesce(p_summary,''))) not between 20 and 4000 then raise exception 'Invalid approval request'; end if;
 insert into public.hr_approval_requests(subject_type,subject_id,title,summary,submitted_by) values(p_type,p_subject,trim(p_title),trim(p_summary),actor) returning id into result;
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id) values(actor,'HR_APPROVAL_SUBMITTED','hr_approval',result::text); return result; end $$;
revoke all on function public.submit_hr_approval(text,uuid,text,text) from public,anon; grant execute on function public.submit_hr_approval(text,uuid,text,text) to authenticated;

create function public.decide_hr_approval(p_id uuid,p_status public.hr_approval_status,p_rationale text) returns void language plpgsql security definer set search_path='' as $$ declare actor uuid; begin
 actor:=public.require_hr(); if p_status not in ('APPROVED','CHANGES_REQUESTED','REJECTED') or length(trim(coalesce(p_rationale,''))) not between 20 and 3000 then raise exception 'A valid decision and rationale are required'; end if;
 update public.hr_approval_requests set status=p_status,decided_by=actor,decided_at=now(),decision_rationale=trim(p_rationale) where id=p_id and status='PENDING'; if not found then raise exception 'Pending approval not found'; end if;
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) values(actor,'HR_APPROVAL_DECIDED','hr_approval',p_id::text,jsonb_build_object('status',p_status)); end $$;
revoke all on function public.decide_hr_approval(uuid,public.hr_approval_status,text) from public,anon; grant execute on function public.decide_hr_approval(uuid,public.hr_approval_status,text) to authenticated;

create function public.save_pipeline_case(p_id uuid,p_reference text,p_role text,p_department text,p_stage text,p_status public.pipeline_status,p_positions integer,p_candidates integer,p_sla timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$ declare actor uuid:=auth.uid(); result uuid; begin
 if public.current_staff_role() is distinct from 'RECRUITER'::public.app_role then raise exception 'Active recruiter access required' using errcode='42501'; end if;
 if coalesce(p_reference,'') !~ '^REC-[A-Z0-9]{8,20}$' or length(trim(coalesce(p_role,''))) not between 2 and 160 or length(trim(coalesce(p_department,''))) not between 2 and 120 or length(trim(coalesce(p_stage,''))) not between 2 and 100 or p_positions not between 1 and 999 or p_candidates<0 then raise exception 'Invalid pipeline case'; end if;
 if p_id is null then insert into public.recruitment_pipeline_cases(reference,role_title,department,stage,status,open_positions,candidate_count,sla_due_at,owner_id,created_by,filled_at) values(p_reference,trim(p_role),trim(p_department),trim(p_stage),p_status,p_positions,p_candidates,p_sla,actor,actor,case when p_status='FILLED' then now() end) returning id into result;
 else update public.recruitment_pipeline_cases set role_title=trim(p_role),department=trim(p_department),stage=trim(p_stage),status=p_status,open_positions=p_positions,candidate_count=p_candidates,sla_due_at=p_sla,stage_entered_at=case when stage is distinct from trim(p_stage) then now() else stage_entered_at end,filled_at=case when p_status='FILLED' then coalesce(filled_at,now()) else null end,updated_at=now() where id=p_id and owner_id=actor returning id into result; if result is null then raise exception 'Owned pipeline case not found'; end if; end if;
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id) values(actor,'PIPELINE_CASE_SAVED','pipeline_case',result::text); return result; end $$;
revoke all on function public.save_pipeline_case(uuid,text,text,text,text,public.pipeline_status,integer,integer,timestamptz) from public,anon; grant execute on function public.save_pipeline_case(uuid,text,text,text,text,public.pipeline_status,integer,integer,timestamptz) to authenticated;

create function public.hr_dashboard_summary() returns jsonb language plpgsql security definer set search_path='' stable as $$ begin
 if public.current_staff_role() is distinct from 'HR_MANAGER'::public.app_role then raise exception 'Active HR access required' using errcode='42501'; end if; return jsonb_build_object(
  'pending_approvals',(select count(*) from public.hr_approval_requests where status='PENDING'),
  'open_pipeline',(select count(*) from public.recruitment_pipeline_cases where status='OPEN'),
  'overdue',(select count(*) from public.recruitment_pipeline_cases where status='OPEN' and sla_due_at<now()),
  'active_policies',(select count(*) from public.hr_policies where status='ACTIVE'),
  'capability_reviews',(select count(*) from public.capability_requests where status='ANALYZED'),
  'filled_90_days',(select count(*) from public.recruitment_pipeline_cases where status='FILLED' and filled_at>now()-interval '90 days'),
  'avg_days_open',(select coalesce(round(avg(extract(epoch from (coalesce(filled_at,now())-opened_at))/86400)::numeric,1),0) from public.recruitment_pipeline_cases where status in ('OPEN','FILLED')),
  'stage_health',(select coalesce(jsonb_agg(row_data order by count desc),'[]'::jsonb) from (select jsonb_build_object('stage',stage,'count',count(*),'overdue',count(*) filter(where sla_due_at<now())) row_data,count(*) count from public.recruitment_pipeline_cases where status='OPEN' group by stage) s)
 ); end $$;
revoke all on function public.hr_dashboard_summary() from public,anon; grant execute on function public.hr_dashboard_summary() to authenticated;

create function public.begin_hr_insight(p_actor uuid,p_model text,p_snapshot jsonb) returns uuid language plpgsql security definer set search_path='' as $$ declare result uuid; begin
 perform pg_advisory_xact_lock(hashtext(p_actor::text)); if not exists(select 1 from public.staff_profiles where user_id=p_actor and is_active and role='HR_MANAGER') then raise exception 'Active HR required'; end if;
 if (select count(*) from public.hr_ai_insight_runs where requested_by=p_actor and created_at>now()-interval '1 hour')>=10 then raise exception 'AI hourly limit reached'; end if;
 insert into public.hr_ai_insight_runs(requested_by,model,prompt_version,input_snapshot) values(p_actor,p_model,'hr-operations-v1',p_snapshot) returning id into result; insert into public.audit_logs(actor_user_id,action,entity_type,entity_id) values(p_actor,'HR_AI_INSIGHT_STARTED','hr_ai_insight',result::text); return result; end $$;
create function public.finish_hr_insight(p_actor uuid,p_id uuid,p_status public.ai_run_status,p_output jsonb,p_error text) returns void language plpgsql security definer set search_path='' as $$ begin
 if p_status not in ('NEEDS_REVIEW','FAILED') then raise exception 'Invalid status'; end if; update public.hr_ai_insight_runs set status=p_status,output=case when p_status='NEEDS_REVIEW' then p_output end,safe_error=case when p_status='FAILED' then left(coalesce(p_error,'AI failed'),500) end,completed_at=now() where id=p_id and requested_by=p_actor and status='RUNNING'; if not found then raise exception 'Running insight not found'; end if; insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata) values(p_actor,'HR_AI_INSIGHT_FINISHED','hr_ai_insight',p_id::text,jsonb_build_object('status',p_status)); end $$;
revoke all on function public.begin_hr_insight(uuid,text,jsonb) from public,anon,authenticated; revoke all on function public.finish_hr_insight(uuid,uuid,public.ai_run_status,jsonb,text) from public,anon,authenticated;
grant execute on function public.begin_hr_insight(uuid,text,jsonb),public.finish_hr_insight(uuid,uuid,public.ai_run_status,jsonb,text) to service_role;
grant select on public.hr_policies,public.hr_approval_requests,public.recruitment_pipeline_cases,public.hr_ai_insight_runs to service_role;
