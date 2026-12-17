-- Append candidate corrections; never overwrite the original extraction or Apply confirmation.
create table public.cv_interpretation_revisions (
  id uuid primary key default gen_random_uuid(),
  interpretation_id uuid not null references public.application_cv_interpretations(id) on delete cascade,
  revision_number integer not null check(revision_number > 0),
  corrected_data jsonb not null check(jsonb_typeof(corrected_data)='object'),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique(interpretation_id,revision_number)
);
create index cv_interpretation_revisions_recent on public.cv_interpretation_revisions(interpretation_id,revision_number desc);
alter table public.cv_interpretation_revisions enable row level security;
revoke all on public.cv_interpretation_revisions from anon,authenticated;
grant select on public.cv_interpretation_revisions to authenticated;
grant select,insert on public.cv_interpretation_revisions to service_role;
create policy "candidate or assigned HR reads CV correction history" on public.cv_interpretation_revisions for select to authenticated
using(exists(select 1 from public.application_cv_interpretations i
  join public.applications a on a.id=i.application_id
  where i.id=interpretation_id and (public.is_candidate_owner(a.candidate_id) or public.can_review_application(a.id))));

create function public.save_cv_interpretation_correction(p_interpretation uuid,p_data jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); target public.application_cv_interpretations%rowtype;
  next_revision integer; result uuid; item jsonb; field_name text;
begin
  select * into target from public.application_cv_interpretations where id=p_interpretation for update;
  if not found or actor is null or not exists(select 1 from public.applications a where a.id=target.application_id
    and public.is_candidate_owner(a.candidate_id)) then
    raise exception 'CV interpretation unavailable' using errcode='42501';
  end if;
  if jsonb_typeof(p_data)<>'object' or length(p_data::text)>20000 then raise exception 'Invalid correction data'; end if;
  if exists(select 1 from jsonb_object_keys(p_data) k where k not in
    ('professionalTitle','summary','experience','education','skills','projects','certifications','technologies','achievements','portfolioUrl','githubUrl','linkedinUrl')) then
    raise exception 'Unsupported correction field';
  end if;
  foreach field_name in array array['professionalTitle','summary','education','portfolioUrl','githubUrl','linkedinUrl'] loop
    if p_data ? field_name and (jsonb_typeof(p_data->field_name)<>'string' or length(p_data->>field_name)>2000) then
      raise exception 'Invalid correction text';
    end if;
  end loop;
  foreach field_name in array array['experience','skills','projects','certifications','technologies','achievements'] loop
    if p_data ? field_name then
      if jsonb_typeof(p_data->field_name)<>'array' or jsonb_array_length(p_data->field_name)>30 then
        raise exception 'Invalid correction list';
      end if;
      for item in select value from jsonb_array_elements(p_data->field_name) loop
        if jsonb_typeof(item)<>'string' or length(item #>> '{}')>500 then raise exception 'Invalid correction item'; end if;
      end loop;
    end if;
  end loop;
  select coalesce(max(revision_number),0)+1 into next_revision from public.cv_interpretation_revisions where interpretation_id=target.id;
  insert into public.cv_interpretation_revisions(interpretation_id,revision_number,corrected_data,created_by)
    values(target.id,next_revision,p_data,actor) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(actor,'CANDIDATE','CV_INTERPRETATION_CORRECTED','application',target.application_id::text,
      jsonb_build_object('interpretation_id',target.id,'revision',next_revision));
  return result;
end $$;
revoke all on function public.save_cv_interpretation_correction(uuid,jsonb) from public,anon;
grant execute on function public.save_cv_interpretation_correction(uuid,jsonb) to authenticated;
