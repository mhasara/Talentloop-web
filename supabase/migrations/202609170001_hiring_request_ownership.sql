create or replace function public.save_hiring_request(p_id uuid,p_title text,p_department text,p_manager uuid,p_justification text,p_positions integer,p_deadline date,p_workflow uuid,p_scorecard uuid,p_submit boolean default false)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid;
begin
 if public.current_staff_role()<>'HIRING_MANAGER' then raise exception 'Only hiring managers can create hiring requests' using errcode='42501'; end if;
 if p_manager<>actor or length(trim(coalesce(p_title,''))) not between 3 and 160 or length(trim(coalesce(p_department,''))) not between 2 and 120 or length(trim(coalesce(p_justification,''))) not between 20 and 5000 or p_positions not between 1 and 999 or p_deadline<current_date then raise exception 'Invalid hiring request'; end if;
 if not exists(select 1 from public.staff_profiles where user_id=actor and is_active and role='HIRING_MANAGER') then raise exception 'Active hiring manager access required' using errcode='42501'; end if;
 if p_workflow is not null and not exists(select 1 from public.admin_configuration where id=p_workflow and kind='workflow' and not archived) then raise exception 'Active workflow required'; end if;
 if p_scorecard is not null and not exists(select 1 from public.admin_configuration where id=p_scorecard and kind='interview' and not archived) then raise exception 'Active scorecard required'; end if;
 if p_id is null then
   insert into public.hiring_requests(title,department,hiring_manager_id,justification,positions,application_deadline,workflow_template_id,scorecard_template_id,status,submitted_by)
   values(trim(p_title),trim(p_department),actor,trim(p_justification),p_positions,p_deadline,p_workflow,p_scorecard,(case when p_submit then 'PENDING_APPROVAL' else 'DRAFT' end)::public.hiring_request_status,actor) returning id into result;
 else
   update public.hiring_requests set title=trim(p_title),department=trim(p_department),justification=trim(p_justification),positions=p_positions,application_deadline=p_deadline,workflow_template_id=p_workflow,scorecard_template_id=p_scorecard,status=case when p_submit then 'PENDING_APPROVAL'::public.hiring_request_status else status end,updated_at=now()
   where id=p_id and status='DRAFT' and submitted_by=actor returning id into result;
   if result is null then raise exception 'Editable request not found'; end if;
 end if;
 insert into public.audit_logs(actor_user_id,action,entity_type,entity_id) values(actor,'HIRING_REQUEST_SAVED','hiring_request',result::text);
 return result;
end$$;

revoke all on function public.save_hiring_request(uuid,text,text,uuid,text,integer,date,uuid,uuid,boolean) from public,anon;
grant execute on function public.save_hiring_request(uuid,text,text,uuid,text,integer,date,uuid,uuid,boolean) to authenticated;