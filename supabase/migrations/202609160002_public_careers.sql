-- Phase 4: public careers catalogue and candidate application intake.
-- Candidates remain separate from Supabase Auth users.

alter table public.vacancies add column slug text;

update public.vacancies
set slug = coalesce(
  nullif(trim(both '-' from regexp_replace(lower(trim(title)), '[^a-z0-9]+', '-', 'g')), ''),
  'vacancy'
) || '-' || lower(substr(reference, 5));

alter table public.vacancies alter column slug set not null;
alter table public.vacancies add constraint vacancies_slug_format
  check (slug = lower(trim(slug)) and slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$');
create unique index vacancies_slug_unique on public.vacancies(slug);

create function public.assign_vacancy_slug()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.slug is null or trim(new.slug) = '' then
    new.slug := coalesce(
      nullif(trim(both '-' from regexp_replace(lower(trim(new.title)), '[^a-z0-9]+', '-', 'g')), ''),
      'vacancy'
    ) || '-' || lower(substr(new.reference, 5));
  end if;
  return new;
end
$$;

create trigger vacancies_assign_slug
before insert on public.vacancies
for each row execute function public.assign_vacancy_slug();

alter table public.candidates
  add column first_name text check (first_name is null or length(trim(first_name)) between 1 and 80),
  add column last_name text check (last_name is null or length(trim(last_name)) between 1 and 80),
  add column location text check (location is null or length(trim(location)) between 2 and 160),
  add column education text check (education is null or length(trim(education)) between 2 and 5000),
  add column current_status text check (current_status is null or current_status in ('STUDENT','EMPLOYED','SELF_EMPLOYED','UNEMPLOYED','OTHER')),
  add column years_experience numeric(4,1) check (years_experience is null or years_experience between 0 and 60),
  add column availability text check (availability is null or length(trim(availability)) between 2 and 160),
  add column portfolio_url text check (portfolio_url is null or (length(portfolio_url) <= 500 and portfolio_url ~ '^https?://')),
  add column github_url text check (github_url is null or (length(github_url) <= 500 and github_url ~ '^https?://')),
  add column linkedin_url text check (linkedin_url is null or (length(linkedin_url) <= 500 and linkedin_url ~ '^https?://'));

create table public.application_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  event_type text not null check (event_type ~ '^[A-Z][A-Z0-9_]{2,80}$'),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now()
);

create index application_events_application_created
  on public.application_events(application_id, created_at desc, id);

alter table public.application_events enable row level security;
revoke all on public.application_events from anon, authenticated;
grant select on public.application_events to authenticated;
grant select, insert on public.application_events to service_role;

create policy "authorized staff read application events"
on public.application_events for select to authenticated
using (
  exists (
    select 1 from public.applications application
    where application.id = application_id
      and (
        public.current_staff_role() = 'HR_MANAGER'
        or application.assigned_recruiter_id = auth.uid()
      )
  )
);

-- Do not expose internal vacancy ownership and workflow identifiers publicly.
revoke select on public.vacancies from anon;

create function public.list_public_vacancies(p_slug text default null)
returns table (
  slug text,
  reference text,
  title text,
  department text,
  location text,
  employment_type text,
  description text,
  requirements jsonb,
  required_skills jsonb,
  openings integer,
  application_deadline date,
  published_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    vacancy.slug,
    vacancy.reference,
    vacancy.title,
    vacancy.department,
    vacancy.location,
    vacancy.employment_type,
    vacancy.description,
    vacancy.requirements,
    vacancy.required_skills,
    request.positions::integer,
    vacancy.application_deadline,
    vacancy.published_at
  from public.vacancies vacancy
  join public.hiring_requests request on request.id = vacancy.hiring_request_id
  where vacancy.status = 'OPEN'
    and vacancy.application_deadline >= current_date
    and (p_slug is null or vacancy.slug = p_slug)
  order by vacancy.published_at desc, vacancy.id
$$;

revoke all on function public.list_public_vacancies(text) from public;
grant execute on function public.list_public_vacancies(text) to anon, authenticated;

create function public.submit_candidate_application(
  p_vacancy_slug text,
  p_first_name text,
  p_last_name text,
  p_email text,
  p_phone text,
  p_location text,
  p_education text,
  p_current_status text,
  p_years_experience numeric,
  p_availability text,
  p_portfolio_url text,
  p_github_url text,
  p_linkedin_url text,
  p_storage_path text,
  p_original_name text,
  p_mime_type text,
  p_size_bytes bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected_vacancy public.vacancies%rowtype;
  new_candidate_id uuid;
  new_application_id uuid;
  application_reference text;
  candidate_email text := lower(trim(coalesce(p_email, '')));
begin
  if length(trim(coalesce(p_first_name, ''))) not between 1 and 80
    or length(trim(coalesce(p_last_name, ''))) not between 1 and 80
    or length(candidate_email) > 254
    or candidate_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or length(trim(coalesce(p_phone, ''))) not between 7 and 30
    or length(trim(coalesce(p_location, ''))) not between 2 and 160
    or length(trim(coalesce(p_education, ''))) not between 2 and 5000
    or p_current_status not in ('STUDENT','EMPLOYED','SELF_EMPLOYED','UNEMPLOYED','OTHER')
    or p_years_experience is null or p_years_experience not between 0 and 60
    or length(trim(coalesce(p_availability, ''))) not between 2 and 160
  then
    raise exception 'Invalid candidate details' using errcode = '22023';
  end if;

  if (p_portfolio_url is not null and (length(p_portfolio_url) > 500 or p_portfolio_url !~ '^https?://'))
    or (p_github_url is not null and (length(p_github_url) > 500 or p_github_url !~ '^https?://'))
    or (p_linkedin_url is not null and (length(p_linkedin_url) > 500 or p_linkedin_url !~ '^https?://'))
    or p_mime_type <> 'application/pdf'
    or p_size_bytes not between 1 and 10485760
    or p_storage_path !~ '^applications/[0-9a-f-]{36}/[A-Za-z0-9._-]+$'
    or length(trim(coalesce(p_original_name, ''))) not between 1 and 255
  then
    raise exception 'Invalid application document' using errcode = '22023';
  end if;

  select vacancy.* into selected_vacancy
  from public.vacancies vacancy
  where vacancy.slug = p_vacancy_slug
    and vacancy.status = 'OPEN'
    and vacancy.application_deadline >= current_date
  for share;

  if selected_vacancy.id is null then
    raise exception 'Vacancy is not available' using errcode = 'P0002';
  end if;

  insert into public.candidates(
    email, full_name, phone, first_name, last_name, location, education,
    current_status, years_experience, availability, portfolio_url,
    github_url, linkedin_url, privacy_status
  ) values (
    candidate_email,
    trim(p_first_name) || ' ' || trim(p_last_name),
    trim(p_phone), trim(p_first_name), trim(p_last_name), trim(p_location), trim(p_education),
    p_current_status, p_years_experience, trim(p_availability),
    nullif(trim(coalesce(p_portfolio_url, '')), ''),
    nullif(trim(coalesce(p_github_url, '')), ''),
    nullif(trim(coalesce(p_linkedin_url, '')), ''),
    'ACTIVE'
  )
  on conflict (normalized_email) do update set
    email = excluded.email,
    full_name = excluded.full_name,
    phone = excluded.phone,
    first_name = excluded.first_name,
    last_name = excluded.last_name,
    location = excluded.location,
    education = excluded.education,
    current_status = excluded.current_status,
    years_experience = excluded.years_experience,
    availability = excluded.availability,
    portfolio_url = excluded.portfolio_url,
    github_url = excluded.github_url,
    linkedin_url = excluded.linkedin_url,
    updated_at = now()
  where candidates.privacy_status <> 'ANONYMIZED'
  returning id into new_candidate_id;

  if new_candidate_id is null then
    raise exception 'Candidate record cannot be reused' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.applications existing
    where existing.candidate_id = new_candidate_id and existing.vacancy_id = selected_vacancy.id
  ) then
    raise exception 'An application for this vacancy already exists for this email' using errcode = '23505';
  end if;

  application_reference := 'APP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 20));

  insert into public.applications(
    candidate_id, vacancy_id, public_reference, stage, source,
    consent_version, consented_at, assigned_recruiter_id
  ) values (
    new_candidate_id, selected_vacancy.id, application_reference, 'APPLIED', 'CAREER_PORTAL',
    'privacy-v1', now(), selected_vacancy.recruiter_id
  ) returning id into new_application_id;

  insert into public.candidate_documents(
    candidate_id, application_id, kind, storage_path, mime_type, size_bytes, original_name
  ) values (
    new_candidate_id, new_application_id, 'CV', p_storage_path, p_mime_type, p_size_bytes, trim(p_original_name)
  );

  insert into public.application_events(application_id, event_type, payload)
  values (new_application_id, 'APPLICATION_SUBMITTED', jsonb_build_object('source', 'CAREER_PORTAL'));

  insert into public.application_stage_history(application_id, from_stage, to_stage, rationale, changed_by)
  values (new_application_id, null, 'APPLIED', 'Candidate submitted an application through the public careers portal.', null);

  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
  values (
    null, 'PUBLIC_APPLICATION_SUBMITTED', 'application', new_application_id::text,
    jsonb_build_object('vacancy_reference', selected_vacancy.reference, 'application_reference', application_reference)
  );

  return jsonb_build_object(
    'application_reference', application_reference,
    'vacancy_title', selected_vacancy.title
  );
end
$$;

revoke all on function public.submit_candidate_application(text,text,text,text,text,text,text,text,numeric,text,text,text,text,text,text,text,bigint) from public, anon, authenticated;
grant execute on function public.submit_candidate_application(text,text,text,text,text,text,text,text,numeric,text,text,text,text,text,text,text,bigint) to service_role;
