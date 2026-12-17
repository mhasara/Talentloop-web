-- Keep the existing vacancy JSON for current public readers while making
-- requirements addressable for evidence requests and candidate submissions.
alter table public.job_requirements add column is_active boolean not null default true;
create index job_requirements_active on public.job_requirements(vacancy_id,id) where is_active;

create function public.sync_vacancy_requirements(p_vacancy uuid,p_requirements jsonb,p_skills jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
  update public.job_requirements set is_active=false,updated_at=now() where vacancy_id=p_vacancy;
  insert into public.job_requirements(vacancy_id,requirement_key,requirement_text,priority)
  select p_vacancy,'REQ-'||upper(substr(md5(item.value),1,16)),item.value,'REQUIRED'
  from (select distinct btrim(value) as value from (
    select jsonb_array_elements_text(p_requirements) as value
    union all select jsonb_array_elements_text(p_skills)
  ) raw where length(btrim(value)) between 3 and 2000) item
  on conflict(vacancy_id,requirement_key) do update set is_active=true,
    requirement_text=excluded.requirement_text,priority=excluded.priority,updated_at=now();
end $$;
revoke all on function public.sync_vacancy_requirements(uuid,jsonb,jsonb) from public,anon,authenticated;

create function public.sync_vacancy_requirements_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform public.sync_vacancy_requirements(new.id,new.requirements,new.required_skills);
  return new;
end $$;
revoke all on function public.sync_vacancy_requirements_trigger() from public;
create trigger sync_vacancy_requirements after insert or update of requirements,required_skills on public.vacancies
for each row execute function public.sync_vacancy_requirements_trigger();

do $$ declare vacancy record;
begin
  for vacancy in select id,requirements,required_skills from public.vacancies loop
    perform public.sync_vacancy_requirements(vacancy.id,vacancy.requirements,vacancy.required_skills);
  end loop;
end $$;
