-- Functional workspaces for recruiters, interviewers and hiring managers.
-- Every write passes through a role-scoped security-definer function and is
-- recorded in the central audit log.

create table public.interviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  interviewer_id uuid not null references public.staff_profiles(user_id),
  scheduled_by uuid not null references auth.users(id),
  scheduled_at timestamptz not null,
  duration_minutes smallint not null default 45 check (duration_minutes between 15 and 240),
  meeting_url text check (meeting_url is null or (length(meeting_url) between 8 and 1000 and meeting_url ~ '^https://')),
  status text not null default 'SCHEDULED' check (status in ('SCHEDULED','COMPLETED','CANCELLED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index interviews_interviewer_schedule on public.interviews(interviewer_id,status,scheduled_at,id);
create index interviews_application on public.interviews(application_id,scheduled_at desc,id);
create unique index one_active_interview_per_panelist on public.interviews(application_id,interviewer_id) where status='SCHEDULED';

create table public.interview_scorecards (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null unique references public.interviews(id) on delete cascade,
  interviewer_id uuid not null references public.staff_profiles(user_id),
  overall_score smallint not null check (overall_score between 1 and 5),
  recommendation text not null check (recommendation in ('STRONG_YES','YES','MIXED','NO','STRONG_NO')),
  strengths text not null check (length(trim(strengths)) between 5 and 4000),
  concerns text not null check (length(trim(concerns)) between 5 and 4000),
  notes text not null check (length(trim(notes)) between 10 and 6000),
  submitted_at timestamptz not null default now()
);
create index interview_scorecards_interviewer on public.interview_scorecards(interviewer_id,submitted_at desc,id);

create table public.hiring_manager_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  hiring_manager_id uuid not null references public.staff_profiles(user_id),
  recommendation text not null check (recommendation in ('ADVANCE','HOLD','DECLINE')),
  rationale text not null check (length(trim(rationale)) between 20 and 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(application_id,hiring_manager_id)
);
create index hiring_manager_reviews_manager on public.hiring_manager_reviews(hiring_manager_id,updated_at desc,id);

alter table public.interviews enable row level security;
alter table public.interview_scorecards enable row level security;
alter table public.hiring_manager_reviews enable row level security;
revoke all on public.interviews,public.interview_scorecards,public.hiring_manager_reviews from anon,authenticated;
grant select on public.interviews,public.interview_scorecards,public.hiring_manager_reviews to authenticated;

create policy "authorized staff read interviews" on public.interviews for select to authenticated
using (
  public.current_staff_role()='HR_MANAGER'
  or interviewer_id=auth.uid()
  or scheduled_by=auth.uid()
);
create policy "interviewer reads own scorecards" on public.interview_scorecards for select to authenticated
using (public.current_staff_role()='HR_MANAGER' or interviewer_id=auth.uid());
create policy "manager reads own reviews" on public.hiring_manager_reviews for select to authenticated
using (public.current_staff_role()='HR_MANAGER' or hiring_manager_id=auth.uid());

drop policy "hr recruiter candidate visibility" on public.candidates;
create policy "authorized candidate visibility" on public.candidates for select to authenticated using (
  public.current_staff_role()='HR_MANAGER'
  or exists(select 1 from public.applications application where application.candidate_id=public.candidates.id and application.assigned_recruiter_id=auth.uid())
  or exists(
    select 1 from public.applications application
    join public.vacancies vacancy on vacancy.id=application.vacancy_id
    join public.hiring_requests request on request.id=vacancy.hiring_request_id
    where application.candidate_id=public.candidates.id and request.hiring_manager_id=auth.uid()
  )
  or exists(
    select 1 from public.applications application
    join public.interviews interview on interview.application_id=application.id
    where application.candidate_id=public.candidates.id and interview.interviewer_id=auth.uid()
  )
);

drop policy "hr recruiter applications" on public.applications;
create policy "authorized application visibility" on public.applications for select to authenticated using (
  public.current_staff_role()='HR_MANAGER'
  or public.applications.assigned_recruiter_id=auth.uid()
  or exists(
    select 1 from public.vacancies vacancy
    join public.hiring_requests request on request.id=vacancy.hiring_request_id
    where vacancy.id=public.applications.vacancy_id and request.hiring_manager_id=auth.uid()
  )
  or exists(select 1 from public.interviews interview where interview.application_id=public.applications.id and interview.interviewer_id=auth.uid())
);

create function public.schedule_interview(
  p_application uuid,
  p_interviewer uuid,
  p_scheduled_at timestamptz,
  p_duration integer,
  p_meeting_url text default null
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare
  actor uuid := auth.uid();
  actor_role text := coalesce(public.current_staff_role()::text, '');
  result uuid;
  previous_stage public.application_stage;
begin
  if actor_role not in ('HR_MANAGER','RECRUITER') then
    raise exception 'Interview scheduling access required' using errcode='42501';
  end if;
  if p_scheduled_at <= now() or p_duration not between 15 and 240
    or (nullif(trim(coalesce(p_meeting_url,'')),'') is not null and trim(p_meeting_url) !~ '^https://')
    or not exists(select 1 from public.staff_profiles where user_id=p_interviewer and is_active and role='INTERVIEWER') then
    raise exception 'Valid interviewer, future time and duration are required';
  end if;
  select stage into previous_stage from public.applications
  where id=p_application and (actor_role='HR_MANAGER' or assigned_recruiter_id=actor)
  for update;
  if previous_stage is null or previous_stage in ('HIRED','REJECTED','WITHDRAWN') then
    raise exception 'Eligible assigned application not found';
  end if;
  insert into public.interviews(application_id,interviewer_id,scheduled_by,scheduled_at,duration_minutes,meeting_url)
  values(p_application,p_interviewer,actor,p_scheduled_at,p_duration,nullif(trim(coalesce(p_meeting_url,'')),''))
  returning id into result;
  if previous_stage <> 'INTERVIEW' then
    update public.applications set stage='INTERVIEW',updated_at=now() where id=p_application;
    insert into public.application_stage_history(application_id,from_stage,to_stage,rationale,changed_by)
    values(p_application,previous_stage,'INTERVIEW','Interview scheduled with an assigned interviewer.',actor);
  end if;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  values(actor,'INTERVIEW_SCHEDULED','interview',result::text,jsonb_build_object('application_id',p_application,'interviewer_id',p_interviewer));
  return result;
end
$$;

create function public.submit_interview_scorecard(
  p_interview uuid,
  p_score integer,
  p_recommendation text,
  p_strengths text,
  p_concerns text,
  p_notes text
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare
  actor uuid := auth.uid();
  result uuid;
begin
  if public.current_staff_role() is distinct from 'INTERVIEWER'::public.app_role then
    raise exception 'Active interviewer access required' using errcode='42501';
  end if;
  if p_score not between 1 and 5 or p_recommendation not in ('STRONG_YES','YES','MIXED','NO','STRONG_NO')
    or length(trim(coalesce(p_strengths,''))) not between 5 and 4000
    or length(trim(coalesce(p_concerns,''))) not between 5 and 4000
    or length(trim(coalesce(p_notes,''))) not between 10 and 6000 then
    raise exception 'Complete scorecard evidence is required';
  end if;
  if not exists(select 1 from public.interviews where id=p_interview and interviewer_id=actor and status='SCHEDULED') then
    raise exception 'Assigned scheduled interview not found';
  end if;
  insert into public.interview_scorecards(interview_id,interviewer_id,overall_score,recommendation,strengths,concerns,notes)
  values(p_interview,actor,p_score,p_recommendation,trim(p_strengths),trim(p_concerns),trim(p_notes))
  returning id into result;
  update public.interviews set status='COMPLETED',updated_at=now() where id=p_interview;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  values(actor,'INTERVIEW_SCORECARD_SUBMITTED','interview_scorecard',result::text,jsonb_build_object('interview_id',p_interview,'recommendation',p_recommendation));
  return result;
end
$$;

create function public.submit_hiring_manager_review(
  p_application uuid,
  p_recommendation text,
  p_rationale text
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare
  actor uuid := auth.uid();
  result uuid;
begin
  if public.current_staff_role() is distinct from 'HIRING_MANAGER'::public.app_role then
    raise exception 'Active hiring manager access required' using errcode='42501';
  end if;
  if p_recommendation not in ('ADVANCE','HOLD','DECLINE') or length(trim(coalesce(p_rationale,''))) not between 20 and 4000 then
    raise exception 'Recommendation and evidence are required';
  end if;
  if not exists(
    select 1 from public.applications application
    join public.vacancies vacancy on vacancy.id=application.vacancy_id
    join public.hiring_requests request on request.id=vacancy.hiring_request_id
    where application.id=p_application and request.hiring_manager_id=actor
      and application.stage in ('SHORTLISTED','INTERVIEW','FINAL_REVIEW')
  ) then raise exception 'Reviewable application not found'; end if;
  insert into public.hiring_manager_reviews(application_id,hiring_manager_id,recommendation,rationale)
  values(p_application,actor,p_recommendation,trim(p_rationale))
  on conflict(application_id,hiring_manager_id) do update
  set recommendation=excluded.recommendation,rationale=excluded.rationale,updated_at=now()
  returning id into result;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  values(actor,'HIRING_MANAGER_REVIEW_SUBMITTED','hiring_manager_review',result::text,jsonb_build_object('application_id',p_application,'recommendation',p_recommendation));
  return result;
end
$$;

revoke all on function public.schedule_interview(uuid,uuid,timestamptz,integer,text) from public,anon;
revoke all on function public.submit_interview_scorecard(uuid,integer,text,text,text,text) from public,anon;
revoke all on function public.submit_hiring_manager_review(uuid,text,text) from public,anon;
grant execute on function public.schedule_interview(uuid,uuid,timestamptz,integer,text) to authenticated;
grant execute on function public.submit_interview_scorecard(uuid,integer,text,text,text,text) to authenticated;
grant execute on function public.submit_hiring_manager_review(uuid,text,text) to authenticated;

notify pgrst, 'reload schema';
