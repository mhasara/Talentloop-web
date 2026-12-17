-- Additive, assignment-scoped interview scheduling for HR, candidates and interviewers.
alter table public.staff_profiles disable trigger enforce_target_staff_role;
create or replace function public.enforce_target_staff_role() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.role not in ('SUPER_ADMIN','HR_MANAGER','INTERVIEWER') then
    raise exception 'Only Admin, HR and Interviewer staff roles are active';
  end if;
  return new;
end $$;
alter table public.staff_profiles enable trigger enforce_target_staff_role;
update public.roles set is_active=true,updated_at=now() where role_key='INTERVIEWER';

create table public.interviewer_profiles(
  user_id uuid primary key references public.staff_profiles(user_id) on delete cascade,
  team text not null default '' check(length(team)<=120),
  specialization text not null default '' check(length(specialization)<=300),
  timezone text not null default 'Asia/Colombo' check(length(timezone) between 3 and 80),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);

create table public.interview_scheduling_requests(
  id uuid primary key default gen_random_uuid(),application_id uuid not null references public.applications(id) on delete cascade,
  created_by_hr uuid not null references public.staff_profiles(user_id),interview_type text not null check(length(btrim(interview_type)) between 3 and 120),
  duration_minutes integer not null check(duration_minutes between 15 and 240),buffer_minutes integer not null default 0 check(buffer_minutes between 0 and 120),
  date_range_start date not null,date_range_end date not null,booking_deadline timestamptz not null,timezone text not null check(length(timezone) between 3 and 80),
  meeting_type text not null check(meeting_type in('ONLINE','ONSITE','HYBRID')),location text not null default '' check(length(location)<=500),
  meeting_url text check(meeting_url is null or meeting_url ~ '^https://'),notes_for_interviewer text not null default '' check(length(notes_for_interviewer)<=2000),
  allow_alternative_request boolean not null default true,status text not null default 'WAITING_INTERVIEWER_AVAILABILITY'
    check(status in('DRAFT','WAITING_INTERVIEWER_AVAILABILITY','READY_FOR_CANDIDATE','WAITING_CANDIDATE','CONFIRMED','CONFLICT','EXPIRED','CANCELLED','COMPLETED')),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  check(date_range_end>=date_range_start and date_range_end<=date_range_start+30 and booking_deadline>created_at)
);
create index interview_scheduling_request_app on public.interview_scheduling_requests(application_id,created_at desc);
create index interview_scheduling_request_status on public.interview_scheduling_requests(status,booking_deadline);

create table public.interview_scheduling_interviewers(
  scheduling_request_id uuid not null references public.interview_scheduling_requests(id) on delete cascade,
  interviewer_id uuid not null references public.staff_profiles(user_id),response_status text not null default 'PENDING'
    check(response_status in('PENDING','AVAILABILITY_SUBMITTED','CONFIRMED','DECLINED','ALTERNATIVE_SUGGESTED')),
  alternative_start timestamptz,alternative_end timestamptz,responded_at timestamptz,created_at timestamptz not null default now(),
  primary key(scheduling_request_id,interviewer_id),check(alternative_end is null or alternative_end>alternative_start)
);
create index scheduling_interviewers_user on public.interview_scheduling_interviewers(interviewer_id,response_status);

create table public.interviewer_availability(
  id uuid primary key default gen_random_uuid(),scheduling_request_id uuid not null references public.interview_scheduling_requests(id) on delete cascade,
  interviewer_id uuid not null references public.staff_profiles(user_id),start_at timestamptz not null,end_at timestamptz not null,
  timezone text not null check(length(timezone) between 3 and 80),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  check(end_at>start_at),unique(scheduling_request_id,interviewer_id,start_at,end_at)
);
create index interviewer_availability_request on public.interviewer_availability(scheduling_request_id,interviewer_id,start_at);

create table public.interview_slots(
  id uuid primary key default gen_random_uuid(),scheduling_request_id uuid not null references public.interview_scheduling_requests(id) on delete cascade,
  start_at timestamptz not null,end_at timestamptz not null,timezone text not null,status text not null default 'AVAILABLE'
    check(status in('AVAILABLE','HELD','BOOKED','CANCELLED','EXPIRED')),version integer not null default 1,updated_at timestamptz not null default now(),
  check(end_at>start_at),unique(scheduling_request_id,start_at)
);
create index interview_slots_available on public.interview_slots(scheduling_request_id,start_at) where status='AVAILABLE';

create table public.interview_bookings(
  id uuid primary key default gen_random_uuid(),scheduling_request_id uuid not null unique references public.interview_scheduling_requests(id) on delete cascade,
  slot_id uuid not null unique references public.interview_slots(id),application_id uuid not null references public.applications(id),candidate_id uuid not null references public.candidates(id),
  confirmation_source text not null check(confirmation_source in('WEB','VOICE','HR_MANUAL')),status text not null default 'CONFIRMED'
    check(status in('CONFIRMED','CANCELLED','RESCHEDULED','COMPLETED','NO_SHOW')),confirmed_at timestamptz not null default now(),updated_at timestamptz not null default now()
);

create table public.interview_schedule_events(
  id uuid primary key default gen_random_uuid(),scheduling_request_id uuid not null references public.interview_scheduling_requests(id) on delete cascade,
  actor_user_id uuid references auth.users(id),event_type text not null,visible_to_candidate boolean not null default false,
  detail text not null default '' check(length(detail)<=1000),metadata jsonb not null default '{}'::jsonb,created_at timestamptz not null default now()
);
create index interview_schedule_events_request on public.interview_schedule_events(scheduling_request_id,created_at desc);

create table public.scheduling_exceptions(
  id uuid primary key default gen_random_uuid(),scheduling_request_id uuid not null references public.interview_scheduling_requests(id) on delete cascade,
  exception_type text not null check(exception_type in('NO_COMMON_SLOTS','CANDIDATE_REJECTED_ALL_SLOTS','REQUEST_HUMAN','VOICE_FOLLOWUP_FAILED','BOOKING_DEADLINE_EXPIRED','INTERVIEWER_NO_RESPONSE','SLOT_BECAME_UNAVAILABLE')),
  suggested_action text not null check(length(btrim(suggested_action)) between 5 and 1000),status text not null default 'OPEN' check(status in('OPEN','RESOLVED')),
  created_at timestamptz not null default now(),resolved_at timestamptz,unique(scheduling_request_id,exception_type,status)
);

create table public.voice_contact_attempts(
  id uuid primary key default gen_random_uuid(),scheduling_request_id uuid not null references public.interview_scheduling_requests(id) on delete cascade,
  candidate_id uuid not null references public.candidates(id),provider text not null,external_call_id text,status text not null,
  attempt_number integer not null check(attempt_number between 1 and 20),started_at timestamptz,ended_at timestamptz,
  outcome text check(outcome is null or outcome in('NO_ANSWER','BOOKED','DECLINED','NO_SLOTS_WORK','REQUESTED_HUMAN','FAILED')),
  consent_verified boolean not null default false,created_at timestamptz not null default now(),unique(scheduling_request_id,attempt_number)
);

create table public.interview_scheduling_settings(
  singleton boolean primary key default true check(singleton),first_reminder_hours integer not null default 24 check(first_reminder_hours between 1 and 168),
  voice_threshold_hours integer not null default 8 check(voice_threshold_hours between 1 and 72),max_voice_attempts integer not null default 2 check(max_voice_attempts between 0 and 5),
  calling_hour_start integer not null default 9 check(calling_hour_start between 0 and 23),calling_hour_end integer not null default 18 check(calling_hour_end between 1 and 24),updated_at timestamptz not null default now()
);
insert into public.interview_scheduling_settings(singleton) values(true);

create table public.interviewer_interview_notes(
  id uuid primary key default gen_random_uuid(),interview_id uuid not null unique references public.interviews(id) on delete cascade,
  interviewer_id uuid not null references public.staff_profiles(user_id),attendance text not null check(attendance in('COMPLETED','NO_SHOW','CANDIDATE_CANCELLED')),
  question_notes jsonb not null default '[]'::jsonb check(jsonb_typeof(question_notes)='array' and jsonb_array_length(question_notes)<=30),
  summary text not null check(length(btrim(summary)) between 10 and 6000),hr_review_status text not null default 'PENDING' check(hr_review_status in('PENDING','ACCEPTED','CLARIFICATION_REQUIRED')),
  created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);

alter table public.candidate_preferences add column automated_voice_contact_consent boolean not null default false;
alter table public.candidate_preferences add column voice_consent_captured_at timestamptz;
alter table public.candidate_preferences add column voice_consent_source text;
alter table public.candidate_preferences add column timezone text not null default 'Asia/Colombo';

alter table public.hr_interview_plans add column approved_at timestamptz;
alter table public.hr_interview_plans add column approved_by uuid references public.staff_profiles(user_id);

do $$ declare t text; begin
  foreach t in array array['interviewer_profiles','interview_scheduling_requests','interview_scheduling_interviewers','interviewer_availability','interview_slots','interview_bookings','interview_schedule_events','scheduling_exceptions','voice_contact_attempts','interviewer_interview_notes'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from anon,authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
  end loop;
end $$;
alter table public.interview_scheduling_settings enable row level security;
revoke all on public.interview_scheduling_settings from anon,authenticated;
grant select on public.interview_scheduling_settings to authenticated;
create policy "admin reads scheduling settings" on public.interview_scheduling_settings for select to authenticated using(public.current_staff_role()='SUPER_ADMIN');

create function public.can_manage_schedule(p_request uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.interview_scheduling_requests r join public.applications a on a.id=r.application_id
    where r.id=p_request and public.can_manage_vacancy(a.vacancy_id))
$$;
create function public.is_assigned_interviewer(p_request uuid) returns boolean language sql stable security definer set search_path='' as $$
  select public.current_staff_role()='INTERVIEWER' and exists(select 1 from public.interview_scheduling_interviewers x
    where x.scheduling_request_id=p_request and x.interviewer_id=auth.uid())
$$;
create function public.is_candidate_schedule_owner(p_request uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.interview_scheduling_requests r join public.applications a on a.id=r.application_id
    where r.id=p_request and public.is_candidate_owner(a.candidate_id))
$$;
revoke all on function public.can_manage_schedule(uuid),public.is_assigned_interviewer(uuid),public.is_candidate_schedule_owner(uuid) from public,anon;
grant execute on function public.can_manage_schedule(uuid),public.is_assigned_interviewer(uuid),public.is_candidate_schedule_owner(uuid) to authenticated;

create policy "self interviewer profile" on public.interviewer_profiles for select to authenticated using(user_id=auth.uid());
create policy "schedule participants read request" on public.interview_scheduling_requests for select to authenticated using(public.can_manage_schedule(id) or public.is_assigned_interviewer(id) or public.is_candidate_schedule_owner(id));
create policy "hr or assigned reads panel" on public.interview_scheduling_interviewers for select to authenticated using(public.can_manage_schedule(scheduling_request_id) or interviewer_id=auth.uid());
create policy "hr or owner reads availability" on public.interviewer_availability for select to authenticated using(public.can_manage_schedule(scheduling_request_id) or interviewer_id=auth.uid());
create policy "candidate safe slots" on public.interview_slots for select to authenticated using(public.can_manage_schedule(scheduling_request_id) or public.is_assigned_interviewer(scheduling_request_id) or (public.is_candidate_schedule_owner(scheduling_request_id) and status in('AVAILABLE','BOOKED')));
create policy "booking participants" on public.interview_bookings for select to authenticated using(public.can_manage_schedule(scheduling_request_id) or public.is_assigned_interviewer(scheduling_request_id) or public.is_candidate_schedule_owner(scheduling_request_id));
create policy "schedule events participants" on public.interview_schedule_events for select to authenticated using(public.can_manage_schedule(scheduling_request_id) or public.is_assigned_interviewer(scheduling_request_id) or (visible_to_candidate and public.is_candidate_schedule_owner(scheduling_request_id)));
create policy "hr reads scheduling exceptions" on public.scheduling_exceptions for select to authenticated using(public.can_manage_schedule(scheduling_request_id));
create policy "hr reads voice attempts" on public.voice_contact_attempts for select to authenticated using(public.can_manage_schedule(scheduling_request_id));
create policy "interviewer owns notes" on public.interviewer_interview_notes for select to authenticated using(interviewer_id=auth.uid() or exists(select 1 from public.interviews i join public.applications a on a.id=i.application_id where i.id=interview_id and public.can_manage_vacancy(a.vacancy_id)));
create policy "assigned interviewer reads approved plans" on public.hr_interview_plans for select to authenticated using(approved_at is not null and exists(select 1 from public.interview_scheduling_requests r join public.interview_scheduling_interviewers x on x.scheduling_request_id=r.id where r.application_id=hr_interview_plans.application_id and x.interviewer_id=auth.uid()));

create function public.create_interview_scheduling_request(p_application uuid,p_interview_type text,p_duration integer,p_buffer integer,p_start date,p_end date,p_deadline timestamptz,p_timezone text,p_meeting_type text,p_location text,p_meeting_url text,p_notes text,p_allow_alternative boolean,p_interviewers uuid[]) returns uuid
language plpgsql security definer set search_path='' as $$ declare result uuid; actor uuid:=auth.uid(); interviewer uuid;
begin
  if not public.can_review_application(p_application) then raise exception 'Application outside HR scope' using errcode='42501'; end if;
  if length(btrim(coalesce(p_interview_type,''))) not between 3 and 120 or p_duration not between 15 and 240 or p_buffer not between 0 and 120 or p_end<p_start or p_end>p_start+30 or p_deadline<=now() or p_deadline>((p_end+1)::timestamp at time zone p_timezone) or p_meeting_type not in('ONLINE','ONSITE','HYBRID') or cardinality(p_interviewers) not between 1 and 10 then raise exception 'Valid scheduling details required' using errcode='22023'; end if;
  if exists(select 1 from unnest(p_interviewers) u where not exists(select 1 from public.staff_profiles s where s.user_id=u and s.is_active and s.role='INTERVIEWER')) then raise exception 'Active interviewers required'; end if;
  insert into public.interview_scheduling_requests(application_id,created_by_hr,interview_type,duration_minutes,buffer_minutes,date_range_start,date_range_end,booking_deadline,timezone,meeting_type,location,meeting_url,notes_for_interviewer,allow_alternative_request)
  values(p_application,actor,btrim(p_interview_type),p_duration,p_buffer,p_start,p_end,p_deadline,p_timezone,p_meeting_type,btrim(coalesce(p_location,'')),nullif(btrim(coalesce(p_meeting_url,'')),''),btrim(coalesce(p_notes,'')),p_allow_alternative) returning id into result;
  foreach interviewer in array p_interviewers loop insert into public.interview_scheduling_interviewers values(result,interviewer,'PENDING',null,null,null,now()); end loop;
  update public.hr_interview_plans set approved_at=now(),approved_by=actor where id=(select id from public.hr_interview_plans where application_id=p_application order by created_at desc limit 1) and approved_at is null;
  update public.applications set stage='INTERVIEW',updated_at=now() where id=p_application and stage not in('INTERVIEW','FINAL_REVIEW','OFFER','HIRED','REJECTED','WITHDRAWN');
  insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,detail) values(result,actor,'SCHEDULING_REQUEST_CREATED','HR requested interviewer availability.');
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(actor,'USER','INTERVIEW_SCHEDULING_REQUEST_CREATED','interview_scheduling_request',result::text,jsonb_build_object('application_id',p_application,'interviewers',cardinality(p_interviewers)));
  return result;
end $$;

create function public.submit_interviewer_availability(p_request uuid,p_timezone text,p_intervals jsonb) returns void
language plpgsql security definer set search_path='' as $$ declare actor uuid:=auth.uid(); item jsonb; starts timestamptz; ends timestamptz; req public.interview_scheduling_requests%rowtype;
begin
  if not public.is_assigned_interviewer(p_request) then raise exception 'Assigned interviewer required' using errcode='42501'; end if;
  select * into req from public.interview_scheduling_requests where id=p_request for update;
  if req.status<>'WAITING_INTERVIEWER_AVAILABILITY' or jsonb_typeof(p_intervals)<>'array' or jsonb_array_length(p_intervals) not between 1 and 30 then raise exception 'Availability request is locked or invalid'; end if;
  delete from public.interviewer_availability where scheduling_request_id=p_request and interviewer_id=actor;
  for item in select value from jsonb_array_elements(p_intervals) loop
    begin starts=(item->>'start_at')::timestamptz; ends=(item->>'end_at')::timestamptz; exception when others then raise exception 'Invalid availability time'; end;
    if ends-starts < make_interval(mins=>req.duration_minutes) or starts < (req.date_range_start::timestamp at time zone req.timezone) or ends > ((req.date_range_end+1)::timestamp at time zone req.timezone) or exists(select 1 from public.interviewer_availability a where a.scheduling_request_id=p_request and a.interviewer_id=actor and tstzrange(a.start_at,a.end_at,'[)') && tstzrange(starts,ends,'[)')) then raise exception 'Availability is outside the range, too short, or overlapping'; end if;
    insert into public.interviewer_availability(scheduling_request_id,interviewer_id,start_at,end_at,timezone) values(p_request,actor,starts,ends,p_timezone);
  end loop;
  update public.interview_scheduling_interviewers set response_status='AVAILABILITY_SUBMITTED',responded_at=now() where scheduling_request_id=p_request and interviewer_id=actor;
  insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,detail) values(p_request,actor,'INTERVIEWER_AVAILABILITY_SUBMITTED','An assigned interviewer submitted availability.');
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id) values(actor,'USER','INTERVIEWER_AVAILABILITY_SUBMITTED','interview_scheduling_request',p_request::text);
end $$;

create function public.calculate_interview_slots(p_request uuid) returns integer language plpgsql security definer set search_path='' as $$ declare req public.interview_scheduling_requests%rowtype; candidate_start timestamptz; made integer:=0; panel_count integer;
begin
  if not public.can_manage_schedule(p_request) then raise exception 'HR scheduling access required' using errcode='42501'; end if;
  select * into req from public.interview_scheduling_requests where id=p_request for update;
  if req.status not in('WAITING_INTERVIEWER_AVAILABILITY','READY_FOR_CANDIDATE','WAITING_CANDIDATE','CONFLICT') then raise exception 'Schedule cannot be recalculated'; end if;
  select count(*) into panel_count from public.interview_scheduling_interviewers where scheduling_request_id=p_request;
  if panel_count=0 or exists(select 1 from public.interview_scheduling_interviewers where scheduling_request_id=p_request and response_status<>'AVAILABILITY_SUBMITTED') then raise exception 'All interviewers must submit availability'; end if;
  update public.interview_slots set status='CANCELLED',version=version+1,updated_at=now() where scheduling_request_id=p_request and status='AVAILABLE';
  for candidate_start in select g from generate_series(req.date_range_start::timestamp at time zone req.timezone,((req.date_range_end+1)::timestamp at time zone req.timezone)-make_interval(mins=>req.duration_minutes),make_interval(mins=>greatest(15,req.duration_minutes+req.buffer_minutes))) g loop
    if (select count(distinct a.interviewer_id) from public.interviewer_availability a where a.scheduling_request_id=p_request and a.start_at<=candidate_start and a.end_at>=candidate_start+make_interval(mins=>req.duration_minutes+req.buffer_minutes))=panel_count
      and not exists(select 1 from public.interviews i join public.interview_scheduling_interviewers x on x.interviewer_id=i.interviewer_id where x.scheduling_request_id=p_request and i.status='SCHEDULED' and tstzrange(i.scheduled_at,i.scheduled_at+make_interval(mins=>i.duration_minutes),'[)') && tstzrange(candidate_start,candidate_start+make_interval(mins=>req.duration_minutes+req.buffer_minutes),'[)')) then
      insert into public.interview_slots(scheduling_request_id,start_at,end_at,timezone) values(p_request,candidate_start,candidate_start+make_interval(mins=>req.duration_minutes),req.timezone) on conflict(scheduling_request_id,start_at) do update set status='AVAILABLE',end_at=excluded.end_at,version=public.interview_slots.version+1,updated_at=now(); made:=made+1;
    end if;
  end loop;
  if made=0 then update public.interview_scheduling_requests set status='CONFLICT',updated_at=now() where id=p_request; insert into public.scheduling_exceptions(scheduling_request_id,exception_type,suggested_action) values(p_request,'NO_COMMON_SLOTS','Ask the interview panel for additional availability.') on conflict do nothing;
  else update public.interview_scheduling_requests set status='WAITING_CANDIDATE',updated_at=now() where id=p_request; insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,visible_to_candidate,detail,metadata) values(p_request,auth.uid(),'CANDIDATE_INVITED',true,'Interview times are ready to book.',jsonb_build_object('slot_count',made)); end if;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(auth.uid(),'USER','INTERVIEW_SLOTS_GENERATED','interview_scheduling_request',p_request::text,jsonb_build_object('slot_count',made)); return made;
end $$;

create function public.book_interview_slot(p_slot uuid,p_source text default 'WEB') returns uuid language plpgsql security definer set search_path='' as $$ declare chosen public.interview_slots%rowtype; req public.interview_scheduling_requests%rowtype; app public.applications%rowtype; booking uuid; panel record;
begin
  select * into chosen from public.interview_slots where id=p_slot for update;
  if chosen.id is null then raise exception 'Interview time not found'; end if;
  select * into req from public.interview_scheduling_requests where id=chosen.scheduling_request_id for update;
  if not public.is_candidate_schedule_owner(req.id) and not (p_source='HR_MANUAL' and public.can_manage_schedule(req.id)) and not (p_source='VOICE' and current_setting('request.jwt.claim.role',true)='service_role') then raise exception 'Candidate scheduling access required' using errcode='42501'; end if;
  if chosen.status<>'AVAILABLE' then raise exception 'That time was just booked. Please choose another available time.' using errcode='40001'; end if;
  if req.status<>'WAITING_CANDIDATE' or (p_source<>'HR_MANUAL' and req.booking_deadline<=now()) or chosen.start_at<=now() then raise exception 'This booking invitation is no longer active'; end if;
  select * into app from public.applications where id=req.application_id;
  update public.interview_slots set status='BOOKED',version=version+1,updated_at=now() where id=p_slot and status='AVAILABLE';
  if not found then raise exception 'That time was just booked. Please choose another available time.' using errcode='40001'; end if;
  insert into public.interview_bookings(scheduling_request_id,slot_id,application_id,candidate_id,confirmation_source) values(req.id,p_slot,app.id,app.candidate_id,p_source) returning id into booking;
  for panel in select interviewer_id from public.interview_scheduling_interviewers where scheduling_request_id=req.id loop insert into public.interviews(application_id,interviewer_id,scheduled_by,scheduled_at,duration_minutes,meeting_url) values(app.id,panel.interviewer_id,req.created_by_hr,chosen.start_at,req.duration_minutes,req.meeting_url) on conflict(application_id,interviewer_id) where status='SCHEDULED' do update set scheduled_at=excluded.scheduled_at,duration_minutes=excluded.duration_minutes,meeting_url=excluded.meeting_url,updated_at=now(); end loop;
  update public.interview_scheduling_requests set status='CONFIRMED',updated_at=now() where id=req.id;
  update public.interview_slots set status='CANCELLED',version=version+1,updated_at=now() where scheduling_request_id=req.id and id<>p_slot and status='AVAILABLE';
  insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,visible_to_candidate,detail,metadata) values(req.id,auth.uid(),'INTERVIEW_CONFIRMED',true,'Interview booking confirmed.',jsonb_build_object('slot_id',p_slot));
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(auth.uid(),case when p_source='WEB' then 'CANDIDATE' else 'USER' end,'INTERVIEW_BOOKED','interview_booking',booking::text,jsonb_build_object('source',p_source)); return booking;
end $$;

create function public.respond_to_interview_invitation(p_request uuid,p_action text,p_reason text default null,p_preference text default null) returns void language plpgsql security definer set search_path='' as $$ declare kind text;
begin
  if not public.is_candidate_schedule_owner(p_request) and current_setting('request.jwt.claim.role',true)<>'service_role' then raise exception 'Candidate scheduling access required' using errcode='42501'; end if;
  if p_action not in('DECLINE','NO_SLOTS_WORK','REQUEST_HUMAN') then raise exception 'Invalid scheduling response'; end if;
  if length(coalesce(p_reason,''))>1000 or length(coalesce(p_preference,''))>2000 then raise exception 'Response too long'; end if;
  kind:=case p_action when 'DECLINE' then 'CANDIDATE_REJECTED_ALL_SLOTS' when 'NO_SLOTS_WORK' then 'CANDIDATE_REJECTED_ALL_SLOTS' else 'REQUEST_HUMAN' end;
  update public.interview_scheduling_requests set status=case when p_action='DECLINE' then 'CANCELLED' else 'CONFLICT' end,updated_at=now() where id=p_request and status='WAITING_CANDIDATE'; if not found then raise exception 'Invitation is not active'; end if;
  insert into public.scheduling_exceptions(scheduling_request_id,exception_type,suggested_action) values(p_request,kind,case when p_action='REQUEST_HUMAN' then 'Contact the candidate personally and stop automated scheduling.' else 'Review the candidate availability and offer alternatives.' end) on conflict do nothing;
  insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,visible_to_candidate,detail,metadata) values(p_request,auth.uid(),p_action,true,'Candidate scheduling response recorded.',jsonb_build_object('reason',p_reason,'preference',p_preference));
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id) values(auth.uid(),'CANDIDATE','INTERVIEW_INVITATION_'||p_action,'interview_scheduling_request',p_request::text);
end $$;

create function public.interviewer_respond_to_slot(p_request uuid,p_action text,p_start timestamptz default null,p_end timestamptz default null) returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.is_assigned_interviewer(p_request) or p_action not in('CONFIRM','DECLINE','SUGGEST_ALTERNATIVE') then raise exception 'Assigned interviewer response required' using errcode='42501'; end if;
  if p_action='SUGGEST_ALTERNATIVE' and (p_start is null or p_end is null or p_end<=p_start) then raise exception 'Valid alternative required'; end if;
  update public.interview_scheduling_interviewers set response_status=case p_action when 'CONFIRM' then 'CONFIRMED' when 'DECLINE' then 'DECLINED' else 'ALTERNATIVE_SUGGESTED' end,alternative_start=case when p_action='SUGGEST_ALTERNATIVE' then p_start end,alternative_end=case when p_action='SUGGEST_ALTERNATIVE' then p_end end,responded_at=now() where scheduling_request_id=p_request and interviewer_id=auth.uid();
  insert into public.interview_schedule_events(scheduling_request_id,actor_user_id,event_type,detail) values(p_request,auth.uid(),'INTERVIEWER_'||p_action,'Interviewer responded to the proposed schedule.');
end $$;

create function public.submit_interviewer_notes(p_interview uuid,p_attendance text,p_notes jsonb,p_summary text) returns uuid language plpgsql security definer set search_path='' as $$ declare result uuid; app_id uuid;
begin
  if public.current_staff_role()<>'INTERVIEWER' or not exists(select 1 from public.interviews where id=p_interview and interviewer_id=auth.uid() and status='SCHEDULED') then raise exception 'Assigned interview required' using errcode='42501'; end if;
  if p_attendance not in('COMPLETED','NO_SHOW','CANDIDATE_CANCELLED') or jsonb_typeof(p_notes)<>'array' or jsonb_array_length(p_notes)>30 or length(btrim(coalesce(p_summary,''))) not between 10 and 6000 then raise exception 'Valid interview notes required'; end if;
  insert into public.interviewer_interview_notes(interview_id,interviewer_id,attendance,question_notes,summary) values(p_interview,auth.uid(),p_attendance,p_notes,btrim(p_summary)) returning id into result;
  update public.interviews set status=case when p_attendance='COMPLETED' then 'COMPLETED' else 'CANCELLED' end,updated_at=now() where id=p_interview returning application_id into app_id;
  update public.interview_scheduling_requests set status=case when p_attendance='COMPLETED' then 'COMPLETED' else status end,updated_at=now() where application_id=app_id and status='CONFIRMED';
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(auth.uid(),'USER','INTERVIEWER_NOTES_SUBMITTED','interview',p_interview::text,jsonb_build_object('attendance',p_attendance)); return result;
end $$;

create function public.approve_interview_plan(p_plan uuid) returns void language plpgsql security definer set search_path='' as $$ declare app_id uuid;
begin select application_id into app_id from public.hr_interview_plans where id=p_plan; if app_id is null or not public.can_review_application(app_id) then raise exception 'HR interview plan access required' using errcode='42501'; end if; update public.hr_interview_plans set approved_at=now(),approved_by=auth.uid() where id=p_plan; insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id) values(auth.uid(),'USER','INTERVIEW_PLAN_APPROVED','hr_interview_plan',p_plan::text); end $$;

create function public.save_voice_contact_consent(p_consent boolean,p_timezone text) returns void language plpgsql security definer set search_path='' as $$ declare candidate uuid;
begin select id into candidate from public.candidates where auth_user_id=auth.uid() and privacy_status='ACTIVE'; if candidate is null then raise exception 'Candidate account required' using errcode='42501'; end if; insert into public.candidate_preferences(candidate_id,automated_voice_contact_consent,voice_consent_captured_at,voice_consent_source,timezone) values(candidate,p_consent,now(),'CANDIDATE_PORTAL',p_timezone) on conflict(candidate_id) do update set automated_voice_contact_consent=excluded.automated_voice_contact_consent,voice_consent_captured_at=now(),voice_consent_source='CANDIDATE_PORTAL',timezone=excluded.timezone,updated_at=now(); insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata) values(auth.uid(),'CANDIDATE','VOICE_CONTACT_CONSENT_UPDATED','candidate',candidate::text,jsonb_build_object('consent',p_consent)); end $$;

create function public.process_interview_scheduling_recovery() returns jsonb language plpgsql security definer set search_path='' as $$ declare req record; settings public.interview_scheduling_settings%rowtype; reminders integer:=0; calls integer:=0; expired integer:=0; attempts integer; local_hour integer;
begin
 if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then raise exception 'Service role required' using errcode='42501'; end if;
 select * into settings from public.interview_scheduling_settings where singleton;
 for req in select r.*,a.candidate_id,p.automated_voice_contact_consent,p.timezone candidate_timezone from public.interview_scheduling_requests r join public.applications a on a.id=r.application_id left join public.candidate_preferences p on p.candidate_id=a.candidate_id where r.status in('WAITING_INTERVIEWER_AVAILABILITY','WAITING_CANDIDATE') loop
   if req.booking_deadline<=now() then update public.interview_scheduling_requests set status='EXPIRED',updated_at=now() where id=req.id; insert into public.scheduling_exceptions(scheduling_request_id,exception_type,suggested_action) values(req.id,'BOOKING_DEADLINE_EXPIRED','Review the expired invitation and contact the participants if rescheduling is appropriate.') on conflict do nothing; expired:=expired+1;
   elsif req.status='WAITING_INTERVIEWER_AVAILABILITY' and not exists(select 1 from public.interview_schedule_events e where e.scheduling_request_id=req.id and e.event_type='INTERVIEWER_REMINDER' and e.created_at>now()-interval '24 hours') then insert into public.interview_schedule_events(scheduling_request_id,event_type,detail) values(req.id,'INTERVIEWER_REMINDER','Availability reminder created for outstanding interviewers.'); reminders:=reminders+1;
   elsif req.status='WAITING_CANDIDATE' then
     if req.booking_deadline-now()<=make_interval(hours=>settings.first_reminder_hours) and not exists(select 1 from public.interview_schedule_events e where e.scheduling_request_id=req.id and e.event_type='CANDIDATE_BOOKING_REMINDER') then insert into public.interview_schedule_events(scheduling_request_id,event_type,visible_to_candidate,detail) values(req.id,'CANDIDATE_BOOKING_REMINDER',true,'Please choose an interview time before the booking deadline.'); reminders:=reminders+1; end if;
     select count(*) into attempts from public.voice_contact_attempts where scheduling_request_id=req.id; local_hour:=extract(hour from now() at time zone coalesce(req.candidate_timezone,req.timezone));
     if req.booking_deadline-now()<=make_interval(hours=>settings.voice_threshold_hours) and coalesce(req.automated_voice_contact_consent,false) and attempts<settings.max_voice_attempts and local_hour>=settings.calling_hour_start and local_hour<settings.calling_hour_end then insert into public.voice_contact_attempts(scheduling_request_id,candidate_id,provider,status,attempt_number,consent_verified) values(req.id,req.candidate_id,'UNCONFIGURED','QUEUED',attempts+1,true); calls:=calls+1; end if;
   end if;
 end loop;
 insert into public.audit_logs(actor_type,action,entity_type,metadata) values('SYSTEM','INTERVIEW_SCHEDULING_RECOVERY_RUN','interview_scheduling',jsonb_build_object('reminders',reminders,'voice_queued',calls,'expired',expired)); return jsonb_build_object('reminders',reminders,'voice_queued',calls,'expired',expired);
end $$;
revoke all on function public.process_interview_scheduling_recovery() from public,anon,authenticated;
grant execute on function public.process_interview_scheduling_recovery() to service_role;

create function public.list_active_interviewers() returns table(user_id uuid,full_name text,team text,specialization text,timezone text)
language sql stable security definer set search_path='' as $$
  select s.user_id,s.full_name,coalesce(i.team,''),coalesce(i.specialization,''),coalesce(i.timezone,'Asia/Colombo')
  from public.staff_profiles s left join public.interviewer_profiles i on i.user_id=s.user_id
  where s.is_active and s.role='INTERVIEWER' and public.current_staff_role()='HR_MANAGER'
  order by s.full_name
$$;

create function public.interviewer_schedule_overview() returns jsonb language plpgsql stable security definer set search_path='' as $$ declare result jsonb;
begin
 if public.current_staff_role()<>'INTERVIEWER' then raise exception 'Interviewer access required' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('request_id',r.id,'application_id',r.application_id,'job_title',v.title,'candidate_name',c.full_name,'interview_type',r.interview_type,'duration_minutes',r.duration_minutes,'date_range_start',r.date_range_start,'date_range_end',r.date_range_end,'booking_deadline',r.booking_deadline,'timezone',r.timezone,'meeting_type',r.meeting_type,'location',r.location,'status',r.status,'response_status',x.response_status,'notes_for_interviewer',r.notes_for_interviewer,'booked_start',bslot.start_at,'interview_id',i.id) order by coalesce(bslot.start_at,r.created_at)), '[]'::jsonb) into result
 from public.interview_scheduling_interviewers x join public.interview_scheduling_requests r on r.id=x.scheduling_request_id join public.applications a on a.id=r.application_id join public.candidates c on c.id=a.candidate_id join public.vacancies v on v.id=a.vacancy_id left join public.interview_bookings b on b.scheduling_request_id=r.id and b.status='CONFIRMED' left join public.interview_slots bslot on bslot.id=b.slot_id left join public.interviews i on i.application_id=a.id and i.interviewer_id=auth.uid() and i.status='SCHEDULED' where x.interviewer_id=auth.uid(); return result;
end $$;

create function public.candidate_schedule_overview() returns jsonb language plpgsql stable security definer set search_path='' as $$ declare result jsonb;
begin
 if public.current_actor_role()<>'CANDIDATE' then raise exception 'Candidate access required' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('request_id',r.id,'application_id',r.application_id,'job_title',v.title,'interview_type',r.interview_type,'duration_minutes',r.duration_minutes,'booking_deadline',r.booking_deadline,'timezone',r.timezone,'meeting_type',r.meeting_type,'location',r.location,'meeting_url',case when r.status='CONFIRMED' then r.meeting_url else null end,'status',r.status,'slots',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'start_at',s.start_at,'end_at',s.end_at) order by s.start_at) from public.interview_slots s where s.scheduling_request_id=r.id and s.status in('AVAILABLE','BOOKED')),'[]'::jsonb)) order by r.created_at desc),'[]'::jsonb) into result
 from public.interview_scheduling_requests r join public.applications a on a.id=r.application_id join public.candidates c on c.id=a.candidate_id join public.vacancies v on v.id=a.vacancy_id where c.auth_user_id=auth.uid(); return result;
end $$;

create function public.hr_scheduling_overview() returns jsonb language plpgsql stable security definer set search_path='' as $$ declare result jsonb;
begin
 if public.current_staff_role()<>'HR_MANAGER' then raise exception 'HR access required' using errcode='42501'; end if;
 select jsonb_build_object('requests',coalesce(jsonb_agg(jsonb_build_object('id',r.id,'application_id',r.application_id,'candidate_name',c.full_name,'job_title',v.title,'interview_type',r.interview_type,'status',r.status,'deadline',r.booking_deadline,'booked_start',s.start_at,'panel',(select string_agg(sp.full_name,', ' order by sp.full_name) from public.interview_scheduling_interviewers x join public.staff_profiles sp on sp.user_id=x.interviewer_id where x.scheduling_request_id=r.id)) order by r.updated_at desc),'[]'::jsonb),'exceptions',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'request_id',e.scheduling_request_id,'type',e.exception_type,'suggested_action',e.suggested_action,'created_at',e.created_at) order by e.created_at desc) from public.scheduling_exceptions e where e.status='OPEN' and public.can_manage_schedule(e.scheduling_request_id)),'[]'::jsonb)) into result
 from public.interview_scheduling_requests r join public.applications a on a.id=r.application_id join public.candidates c on c.id=a.candidate_id join public.vacancies v on v.id=a.vacancy_id left join public.interview_bookings b on b.scheduling_request_id=r.id and b.status='CONFIRMED' left join public.interview_slots s on s.id=b.slot_id where public.can_manage_schedule(r.id); return coalesce(result,jsonb_build_object('requests','[]'::jsonb,'exceptions','[]'::jsonb));
end $$;

create function public.interviewer_interview_context(p_interview uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$ declare result jsonb;
begin
 if public.current_staff_role()<>'INTERVIEWER' then raise exception 'Interviewer access required' using errcode='42501'; end if;
 select jsonb_build_object('interview_id',i.id,'candidate_name',c.full_name,'job_title',v.title,'scheduled_at',i.scheduled_at,'duration_minutes',i.duration_minutes,'meeting_url',i.meeting_url,'status',i.status,'plan',(select jsonb_build_object('focus',p.focus,'limitations',p.limitations) from public.hr_interview_plans p where p.application_id=a.id and p.approved_at is not null order by p.approved_at desc limit 1),'requirements',(select coalesce(jsonb_agg(jsonb_build_object('id',jr.id,'text',jr.requirement_text) order by jr.importance desc,jr.created_at),'[]'::jsonb) from public.job_requirements jr where jr.vacancy_id=v.id and jr.is_active)) into result
 from public.interviews i join public.applications a on a.id=i.application_id join public.candidates c on c.id=a.candidate_id join public.vacancies v on v.id=a.vacancy_id where i.id=p_interview and i.interviewer_id=auth.uid(); if result is null then raise exception 'Assigned interview not found'; end if; return result;
end $$;

do $$ declare f text; begin foreach f in array array[
  'create_interview_scheduling_request(uuid,text,integer,integer,date,date,timestamptz,text,text,text,text,text,boolean,uuid[])',
  'submit_interviewer_availability(uuid,text,jsonb)','calculate_interview_slots(uuid)','book_interview_slot(uuid,text)',
  'respond_to_interview_invitation(uuid,text,text,text)','interviewer_respond_to_slot(uuid,text,timestamptz,timestamptz)',
  'submit_interviewer_notes(uuid,text,jsonb,text)','approve_interview_plan(uuid)','save_voice_contact_consent(boolean,text)'] loop
  execute 'revoke all on function public.'||f||' from public,anon'; execute 'grant execute on function public.'||f||' to authenticated'; end loop; end $$;

revoke all on function public.list_active_interviewers(),public.interviewer_schedule_overview(),public.candidate_schedule_overview(),public.hr_scheduling_overview(),public.interviewer_interview_context(uuid) from public,anon;
grant execute on function public.list_active_interviewers(),public.interviewer_schedule_overview(),public.candidate_schedule_overview(),public.hr_scheduling_overview(),public.interviewer_interview_context(uuid) to authenticated;
grant execute on function public.book_interview_slot(uuid,text),public.respond_to_interview_invitation(uuid,text,text,text) to service_role;

-- Reinstate limited role discovery without granting candidate or HR data access.
create or replace function public.current_actor_role() returns text language sql stable security definer set search_path='' as $$
 select case when exists(select 1 from public.staff_profiles s where s.user_id=auth.uid() and s.is_active and s.role='SUPER_ADMIN') then 'ADMIN'
 when exists(select 1 from public.staff_profiles s where s.user_id=auth.uid() and s.is_active and s.role='HR_MANAGER') then 'HR'
 when exists(select 1 from public.staff_profiles s where s.user_id=auth.uid() and s.is_active and s.role='INTERVIEWER') then 'INTERVIEWER'
 when exists(select 1 from public.candidates c where c.auth_user_id=auth.uid() and c.privacy_status='ACTIVE') then 'CANDIDATE' else null end $$;

notify pgrst,'reload schema';
