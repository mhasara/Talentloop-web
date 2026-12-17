-- The HR job workflow keeps legacy foreign keys without exposing an inactive manager role.
create function public.create_hr_job(p_title text,p_department text,p_location text,p_type text,
  p_reality text,p_requirements jsonb,p_skills jsonb,p_deadline date,p_publish boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); request_id uuid; job_id uuid; reference text;
begin
  if public.current_staff_role() is distinct from 'HR_MANAGER' then
    raise exception 'Active HR access required' using errcode='42501';
  end if;
  if length(trim(coalesce(p_title,''))) not between 3 and 160
    or length(trim(coalesce(p_department,''))) not between 2 and 120
    or length(trim(coalesce(p_location,''))) not between 2 and 160
    or length(trim(coalesce(p_reality,''))) not between 50 and 5000
    or p_type not in ('FULL_TIME','PART_TIME','CONTRACT','INTERN')
    or p_deadline < current_date or jsonb_typeof(p_requirements) <> 'array'
    or jsonb_typeof(p_skills) <> 'array'
    or jsonb_array_length(p_requirements) > 30 or jsonb_array_length(p_skills) > 30
    or exists(select 1 from jsonb_array_elements(p_requirements || p_skills) as element(value)
      where jsonb_typeof(element.value) <> 'string' or length(trim(element.value #>> '{}')) not between 3 and 2000) then
    raise exception 'Valid job reality and requirements required';
  end if;
  if p_publish and jsonb_array_length(p_requirements) + jsonb_array_length(p_skills) = 0 then
    raise exception 'Publish at least one requirement';
  end if;
  insert into public.hiring_requests(title,department,hiring_manager_id,justification,positions,
    application_deadline,status,submitted_by,approved_by,decided_at,decision_rationale)
  values(trim(p_title),trim(p_department),actor,trim(p_reality),1,p_deadline,
    'APPROVED',actor,actor,now(),'HR documented the job reality and approved the external job.')
  returning id into request_id;
  reference := 'VAC-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
  insert into public.vacancies(hiring_request_id,reference,title,department,location,employment_type,
    description,requirements,required_skills,application_deadline,status,published_at,created_by)
  values(request_id,reference,trim(p_title),trim(p_department),trim(p_location),p_type,
    trim(p_reality),p_requirements,p_skills,p_deadline,
    case when p_publish then 'OPEN'::public.vacancy_status else 'DRAFT'::public.vacancy_status end,
    case when p_publish then now() end,actor)
  returning id into job_id;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(actor,'USER','HR_JOB_CREATED','vacancy',job_id::text,
      jsonb_build_object('request_id',request_id,'published',p_publish));
  return job_id;
end $$;
revoke all on function public.create_hr_job(text,text,text,text,text,jsonb,jsonb,date,boolean) from public,anon;
grant execute on function public.create_hr_job(text,text,text,text,text,jsonb,jsonb,date,boolean) to authenticated;

-- Admin directory combines existing account domains without duplicating candidate data.
create function public.admin_user_directory() returns table(
  user_id uuid,email text,full_name text,account_role text,account_status text,created_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if public.current_staff_role() is distinct from 'SUPER_ADMIN' then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  return query
    select s.user_id,s.email,s.full_name,
      case when s.role='SUPER_ADMIN' then 'ADMIN' else 'HR' end,
      case when s.is_active then 'ACTIVE' else 'SUSPENDED' end,s.created_at
      from public.staff_profiles s where s.role in ('SUPER_ADMIN','HR_MANAGER')
    union all
    select c.auth_user_id,c.email,c.full_name,'CANDIDATE',c.privacy_status,c.created_at
      from public.candidates c where c.auth_user_id is not null
    order by created_at desc;
end $$;
revoke all on function public.admin_user_directory() from public,anon;
grant execute on function public.admin_user_directory() to authenticated;
