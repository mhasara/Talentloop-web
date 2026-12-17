alter table public.hr_assistant_runs alter column application_id drop not null;
alter table public.hr_assistant_runs add column vacancy_id uuid references public.vacancies(id) on delete cascade;
alter table public.hr_assistant_runs add constraint hr_assistant_scope_check
  check((application_id is not null and vacancy_id is null)
    or (application_id is null and vacancy_id is not null));

create function public.begin_hr_job_assistant_run(p_vacancy uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.can_manage_vacancy(p_vacancy) then
    raise exception 'Job outside HR scope' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if (select count(*) from public.hr_assistant_runs where requested_by=auth.uid()
    and created_at>now()-interval '1 hour')>=15 then
    raise exception 'Assistant hourly limit reached' using errcode='22023';
  end if;
  insert into public.hr_assistant_runs(requested_by,vacancy_id)
    values(auth.uid(),p_vacancy) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','HR_ASSISTANT_USED','hr_assistant_run',result::text,
      jsonb_build_object('vacancy_id',p_vacancy));
  return result;
end $$;
revoke all on function public.begin_hr_job_assistant_run(uuid) from public,anon;
grant execute on function public.begin_hr_job_assistant_run(uuid) to authenticated;
