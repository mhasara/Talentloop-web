-- Public vacancy discovery can be narrowed by a candidate's location.
-- Remote and global roles remain visible for every location.

create or replace function public.list_public_vacancies(
  p_slug text default null,
  p_location text default null
)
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
  select vacancy.slug, vacancy.reference, vacancy.title, vacancy.department,
    vacancy.location, vacancy.employment_type, vacancy.description,
    vacancy.requirements, vacancy.required_skills, request.positions::integer,
    vacancy.application_deadline, vacancy.published_at
  from public.vacancies vacancy
  join public.hiring_requests request on request.id = vacancy.hiring_request_id
  where vacancy.status = 'OPEN'
    and vacancy.application_deadline >= current_date
    and (p_slug is null or vacancy.slug = p_slug)
    and (
      nullif(trim(coalesce(p_location, '')), '') is null
      or lower(vacancy.location) ~ '\m(remote|global|worldwide)\M'
      or exists (
        select 1
        from regexp_split_to_table(lower(trim(p_location)), '[^a-z0-9]+') as candidate_term
        where length(candidate_term) >= 3
          and lower(vacancy.location) like '%' || candidate_term || '%'
      )
    )
  order by vacancy.published_at desc, vacancy.id
$$;

revoke all on function public.list_public_vacancies(text, text) from public;
grant execute on function public.list_public_vacancies(text, text) to anon, authenticated;