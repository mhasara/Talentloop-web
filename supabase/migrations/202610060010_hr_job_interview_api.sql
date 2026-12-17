-- Browser APIs use the three-role vocabulary; old database columns remain for history.
create function public.update_hr_job(p_job uuid,p_title text,p_department text,p_location text,
  p_type text,p_reality text,p_requirements jsonb,p_skills jsonb,p_deadline date,p_publish boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare request_id uuid; result uuid;
begin
  if not public.can_manage_vacancy(p_job) then raise exception 'Job outside HR scope' using errcode='42501'; end if;
  select hiring_request_id into request_id from public.vacancies where id=p_job;
  result:=public.save_vacancy(p_job,request_id,p_title,p_department,p_location,p_type,
    p_reality,p_requirements,p_skills,p_deadline,null,
    case when p_publish then 'OPEN'::public.vacancy_status else 'DRAFT'::public.vacancy_status end);
  return result;
end $$;
revoke all on function public.update_hr_job(uuid,text,text,text,text,text,jsonb,jsonb,date,boolean) from public,anon;
grant execute on function public.update_hr_job(uuid,text,text,text,text,text,jsonb,jsonb,date,boolean) to authenticated;

create function public.schedule_hr_interview(p_application uuid,p_scheduled_at timestamptz,
  p_duration integer,p_meeting_url text default null)
returns uuid language plpgsql security definer set search_path='' as $$
begin
  if not public.can_review_application(p_application) then
    raise exception 'Application outside HR scope' using errcode='42501';
  end if;
  return public.schedule_interview(p_application,auth.uid(),p_scheduled_at,p_duration,p_meeting_url);
end $$;
revoke all on function public.schedule_hr_interview(uuid,timestamptz,integer,text) from public,anon;
grant execute on function public.schedule_hr_interview(uuid,timestamptz,integer,text) to authenticated;

revoke execute on function public.save_vacancy(uuid,uuid,text,text,text,text,text,jsonb,jsonb,date,uuid,public.vacancy_status) from authenticated;
revoke execute on function public.schedule_interview(uuid,uuid,timestamptz,integer,text) from authenticated;
