create or replace function public.change_vacancy_status(p_vacancy uuid,p_status public.vacancy_status)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=public.require_hr();
begin
 if p_status not in ('OPEN','PAUSED','CLOSED') then raise exception 'Invalid vacancy status'; end if;
 update public.vacancies
 set status=p_status,
     published_at=case when p_status='OPEN' then coalesce(published_at,now()) else published_at end,
     closed_at=case when p_status='CLOSED' then coalesce(closed_at,now()) else null end,
     updated_at=now()
 where id=p_vacancy;
 if not found then raise exception 'Vacancy not found'; end if;
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
 values(actor,'VACANCY_STATUS_CHANGED','vacancy',p_vacancy::text,jsonb_build_object('status',p_status));
end$$;

revoke all on function public.change_vacancy_status(uuid,public.vacancy_status) from public,anon;
grant execute on function public.change_vacancy_status(uuid,public.vacancy_status) to authenticated;