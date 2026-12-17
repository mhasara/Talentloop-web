-- SECURITY DEFINER aggregates must apply the same vacancy scope as RLS.
create or replace function public.hr_ats_dashboard_summary() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if public.current_staff_role() is distinct from 'HR_MANAGER' then
    raise exception 'Active HR access required' using errcode='42501';
  end if;
  return jsonb_build_object(
    'all_applications',(select count(*) from public.applications a where public.can_manage_vacancy(a.vacancy_id)),
    'hiring_requests_pending',(select count(*) from public.hiring_requests h where h.status='PENDING_APPROVAL' and h.submitted_by=auth.uid()),
    'new_applications',(select count(*) from public.applications a where a.stage='APPLIED' and public.can_manage_vacancy(a.vacancy_id)),
    'needs_hr_review',(select count(*) from public.applications a where public.can_manage_vacancy(a.vacancy_id)
      and a.stage not in ('HIRED','REJECTED','WITHDRAWN')
      and not exists(select 1 from public.hr_application_reviews r where r.application_id=a.id)),
    'ai_reviewed',(select count(*) from public.applications a where public.can_manage_vacancy(a.vacancy_id)
      and exists(select 1 from public.application_ai_findings f where f.application_id=a.id and f.kind='MATCH_EVIDENCE')),
    'ready_to_assign',0,
    'upcoming_interviews',(select count(*) from public.interviews i join public.applications a on a.id=i.application_id
      where i.status='SCHEDULED' and i.scheduled_at>=now() and public.can_manage_vacancy(a.vacancy_id))
  );
end $$;
revoke all on function public.hr_ats_dashboard_summary() from public,anon;
grant execute on function public.hr_ats_dashboard_summary() to authenticated;

create or replace function public.hr_dashboard_summary() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if public.current_staff_role() is distinct from 'HR_MANAGER' then
    raise exception 'Active HR access required' using errcode='42501';
  end if;
  return jsonb_build_object(
    'pending_approvals',(select count(*) from public.hr_approval_requests where submitted_by=auth.uid() and status='PENDING'),
    'open_pipeline',(select count(*) from public.recruitment_pipeline_cases where owner_id=auth.uid() and status='OPEN'),
    'overdue',(select count(*) from public.recruitment_pipeline_cases where owner_id=auth.uid() and status='OPEN' and sla_due_at<now()),
    'active_policies',(select count(*) from public.hr_policies where status='ACTIVE'),
    'capability_reviews',(select count(*) from public.capability_requests where status='ANALYZED' and created_by=auth.uid()),
    'filled_90_days',(select count(*) from public.recruitment_pipeline_cases where owner_id=auth.uid() and status='FILLED' and filled_at>now()-interval '90 days'),
    'avg_days_open',(select coalesce(round(avg(extract(epoch from (coalesce(filled_at,now())-opened_at))/86400)::numeric,1),0)
      from public.recruitment_pipeline_cases where owner_id=auth.uid() and status in ('OPEN','FILLED')),
    'stage_health',(select coalesce(jsonb_agg(row_data order by count desc),'[]'::jsonb)
      from (select jsonb_build_object('stage',stage,'count',count(*),'overdue',count(*) filter(where sla_due_at<now())) row_data,count(*) count
        from public.recruitment_pipeline_cases where owner_id=auth.uid() and status='OPEN' group by stage) s)
  );
end $$;
revoke all on function public.hr_dashboard_summary() from public,anon;
grant execute on function public.hr_dashboard_summary() to authenticated;
