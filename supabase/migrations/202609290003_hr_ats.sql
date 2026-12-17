-- HR-owned application review and recruiter handoff.
create table public.hr_application_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null unique references public.applications(id) on delete cascade,
  assessment_score smallint not null check (assessment_score between 1 and 5),
  recommendation text not null check (recommendation in ('PROCEED','HOLD','DECLINE')),
  evidence text not null check (length(trim(evidence)) between 20 and 4000),
  reviewed_by uuid not null references auth.users(id),
  reviewed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index hr_application_reviews_recommendation on public.hr_application_reviews(recommendation, updated_at desc);
alter table public.hr_application_reviews enable row level security;
revoke all on public.hr_application_reviews from anon, authenticated;
grant select on public.hr_application_reviews to authenticated;
create policy "HR reads application reviews" on public.hr_application_reviews
for select to authenticated using (public.current_staff_role() = 'HR_MANAGER');

-- Public applications enter HR intake even when the vacancy has a recruiter owner.
create function public.route_public_application_to_hr() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.source = 'CAREER_PORTAL' then new.assigned_recruiter_id := null; end if;
  return new;
end $$;
create trigger route_public_application_to_hr before insert on public.applications
for each row execute function public.route_public_application_to_hr();

with intake as (
  select id, assigned_recruiter_id from public.applications
  where source = 'CAREER_PORTAL' and stage = 'APPLIED' and assigned_recruiter_id is not null
), updated as (
  update public.applications a set assigned_recruiter_id = null, updated_at = now()
  from intake where a.id = intake.id
  returning a.id, intake.assigned_recruiter_id
)
insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
select null,'PUBLIC_APPLICATION_ROUTED_TO_HR','application',id::text,
  jsonb_build_object('previous_recruiter',assigned_recruiter_id) from updated;

create function public.save_hr_application_review(p_application uuid, p_score integer, p_recommendation text, p_evidence text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor uuid; result uuid; current_stage public.application_stage;
begin
  actor := public.require_hr();
  if p_score not between 1 and 5 or p_recommendation not in ('PROCEED','HOLD','DECLINE')
    or length(trim(coalesce(p_evidence,''))) not between 20 and 4000 then
    raise exception 'Complete human assessment and evidence are required';
  end if;
  select stage into current_stage from public.applications where id = p_application for update;
  if current_stage is null or current_stage in ('HIRED','REJECTED','WITHDRAWN') then
    raise exception 'Active application not found';
  end if;
  insert into public.hr_application_reviews(application_id,assessment_score,recommendation,evidence,reviewed_by)
  values (p_application,p_score,p_recommendation,trim(p_evidence),actor)
  on conflict(application_id) do update set
    assessment_score = excluded.assessment_score, recommendation = excluded.recommendation,
    evidence = excluded.evidence, reviewed_by = actor, reviewed_at = now(), updated_at = now()
  returning id into result;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  values (actor,'HR_APPLICATION_REVIEW_SAVED','application',p_application::text,
    jsonb_build_object('score',p_score,'recommendation',p_recommendation));
  return result;
end $$;
revoke all on function public.save_hr_application_review(uuid,integer,text,text) from public, anon;
grant execute on function public.save_hr_application_review(uuid,integer,text,text) to authenticated;

create function public.assign_application_recruiter(p_application uuid, p_recruiter uuid, p_rationale text)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid; previous uuid; current_stage public.application_stage;
begin
  actor := public.require_hr();
  if length(trim(coalesce(p_rationale,''))) not between 20 and 2000 then
    raise exception 'Assignment rationale must contain 20 to 2000 characters';
  end if;
  if not exists (select 1 from public.staff_profiles where user_id = p_recruiter and is_active and role = 'RECRUITER') then
    raise exception 'Active recruiter required';
  end if;
  select assigned_recruiter_id, stage into previous, current_stage from public.applications
  where id = p_application for update;
  if current_stage is null or current_stage in ('HIRED','REJECTED','WITHDRAWN') then
    raise exception 'Active application not found';
  end if;
  if not exists (select 1 from public.hr_application_reviews
    where application_id = p_application and recommendation = 'PROCEED') then
    raise exception 'HR must record a PROCEED review before assignment';
  end if;
  if previous is not distinct from p_recruiter then raise exception 'Application is already assigned to this recruiter'; end if;
  update public.applications set assigned_recruiter_id = p_recruiter, updated_at = now() where id = p_application;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  values (actor,'APPLICATION_RECRUITER_ASSIGNED','application',p_application::text,
    jsonb_build_object('previous_recruiter',previous,'recruiter',p_recruiter,'rationale',trim(p_rationale)));
end $$;
revoke all on function public.assign_application_recruiter(uuid,uuid,text) from public, anon;
grant execute on function public.assign_application_recruiter(uuid,uuid,text) to authenticated;

-- Provider delivery is performed by the HR-authenticated Edge Function.
create table public.hr_candidate_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique,
  application_id uuid not null references public.applications(id),
  sent_by uuid not null references auth.users(id),
  recipient_email text not null,
  subject text not null check (length(trim(subject)) between 5 and 160),
  body text not null check (length(trim(body)) between 20 and 4000),
  status text not null default 'PENDING' check (status in ('PENDING','SENT','FAILED','DELIVERY_UNKNOWN')),
  provider_message_id text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  check ((status = 'SENT' and sent_at is not null) or (status <> 'SENT' and sent_at is null))
);
create index hr_candidate_messages_application on public.hr_candidate_messages(application_id,created_at desc);
create index hr_candidate_messages_rate on public.hr_candidate_messages(sent_by,created_at desc);
alter table public.hr_candidate_messages enable row level security;
revoke all on public.hr_candidate_messages from anon, authenticated;
grant select on public.hr_candidate_messages to authenticated;
create policy "HR reads candidate messages" on public.hr_candidate_messages
for select to authenticated using (public.current_staff_role() = 'HR_MANAGER');
grant select,insert,update on public.hr_candidate_messages to service_role;

create function public.audit_hr_candidate_message_delivery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'SENT' and old.status is distinct from 'SENT' then
    insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values (new.sent_by,'HR_CANDIDATE_MESSAGE_SENT','application',new.application_id::text,
      jsonb_build_object('request_id',new.request_id));
  end if;
  return new;
end $$;
create trigger audit_hr_candidate_message_delivery after update on public.hr_candidate_messages
for each row execute function public.audit_hr_candidate_message_delivery();

create function public.hr_ats_dashboard_summary() returns jsonb
language plpgsql security definer set search_path = '' stable as $$
begin
  if public.current_staff_role() is distinct from 'HR_MANAGER'::public.app_role then
    raise exception 'Active HR access required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'all_applications', (select count(*) from public.applications),
    'hiring_requests_pending', (select count(*) from public.hiring_requests where status = 'PENDING_APPROVAL'),
    'new_applications', (select count(*) from public.applications where stage = 'APPLIED'),
    'needs_hr_review', (select count(*) from public.applications a where a.stage not in ('HIRED','REJECTED','WITHDRAWN') and not exists (select 1 from public.hr_application_reviews r where r.application_id = a.id)),
    'ai_reviewed', (select count(*) from public.applications a where exists (select 1 from public.application_ai_findings f where f.application_id = a.id and f.kind = 'MATCH_EVIDENCE')),
    'ready_to_assign', (select count(*) from public.applications a join public.hr_application_reviews r on r.application_id = a.id where a.assigned_recruiter_id is null and a.stage not in ('HIRED','REJECTED','WITHDRAWN') and r.recommendation = 'PROCEED'),
    'upcoming_interviews', (select count(*) from public.interviews where status = 'SCHEDULED' and scheduled_at >= now())
  );
end $$;
revoke all on function public.hr_ats_dashboard_summary() from public, anon;
grant execute on function public.hr_ats_dashboard_summary() to authenticated;

notify pgrst, 'reload schema';
