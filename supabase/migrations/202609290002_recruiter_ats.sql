-- Recruiter ATS notes are written through a validated, audited function.
create function public.add_recruiter_note(p_application uuid, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  note_id uuid;
begin
  if public.current_staff_role() is distinct from 'RECRUITER'::public.app_role then
    raise exception 'Active recruiter access required' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_note, ''))) not between 10 and 4000 then
    raise exception 'Note must contain 10 to 4000 characters';
  end if;
  if not exists (
    select 1 from public.applications
    where id = p_application and assigned_recruiter_id = actor
  ) then
    raise exception 'Assigned application not found' using errcode = '42501';
  end if;
  insert into public.recruiter_notes(application_id, note, created_by)
  values (p_application, trim(p_note), actor) returning id into note_id;
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
  values (actor, 'RECRUITER_NOTE_ADDED', 'application', p_application::text,
    jsonb_build_object('note_id', note_id));
  return note_id;
end $$;

revoke all on function public.add_recruiter_note(uuid, text) from public, anon;
grant execute on function public.add_recruiter_note(uuid, text) to authenticated;

-- The database, rather than the browser, enforces the recruitment path.
create or replace function public.move_application(p_application uuid, p_stage public.application_stage, p_rationale text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  actor_role public.app_role := public.current_staff_role();
  previous public.application_stage;
begin
  if actor_role not in ('HR_MANAGER', 'RECRUITER') then
    raise exception 'Recruitment access required' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_rationale, ''))) not between 10 and 2000 then
    raise exception 'Stage rationale required';
  end if;
  select stage into previous from public.applications
  where id = p_application and (actor_role = 'HR_MANAGER' or assigned_recruiter_id = actor)
  for update;
  if previous is null then raise exception 'Assigned application not found' using errcode = '42501'; end if;
  if previous in ('HIRED', 'REJECTED', 'WITHDRAWN') or p_stage = previous then
    raise exception 'Application is closed or already in this stage';
  end if;
  if p_stage = 'HIRED' and actor_role <> 'HR_MANAGER' then
    raise exception 'Only HR can confirm hiring' using errcode = '42501';
  end if;
  if p_stage = 'WITHDRAWN' then
    raise exception 'Candidate withdrawal requires a verified candidate request';
  end if;
  if not (
    (previous = 'APPLIED' and p_stage in ('SCREENING','SHORTLISTED','REJECTED')) or
    (previous = 'SCREENING' and p_stage in ('SHORTLISTED','REJECTED')) or
    (previous = 'SHORTLISTED' and p_stage in ('INTERVIEW','FINAL_REVIEW','REJECTED')) or
    (previous = 'INTERVIEW' and p_stage in ('FINAL_REVIEW','REJECTED')) or
    (previous = 'FINAL_REVIEW' and p_stage in ('OFFER','REJECTED')) or
    (previous = 'OFFER' and p_stage = 'REJECTED') or
    (actor_role = 'HR_MANAGER' and previous in ('FINAL_REVIEW','OFFER') and p_stage = 'HIRED')
  ) then raise exception 'Invalid application stage transition'; end if;
  update public.applications set stage = p_stage, updated_at = now() where id = p_application;
  insert into public.application_stage_history(application_id, from_stage, to_stage, rationale, changed_by)
  values (p_application, previous, p_stage, trim(p_rationale), actor);
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
  values (actor, 'APPLICATION_STAGE_CHANGED', 'application', p_application::text,
    jsonb_build_object('from', previous, 'to', p_stage));
end $$;
