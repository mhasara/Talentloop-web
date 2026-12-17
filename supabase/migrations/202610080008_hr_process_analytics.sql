create function public.hr_evidence_process_analytics() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if public.current_staff_role() is distinct from 'HR_MANAGER' then
    raise exception 'Active HR access required' using errcode='42501';
  end if;
  with scoped as (
    select a.id,a.applied_at,a.updated_at,a.stage from public.applications a
      where public.can_review_application(a.id)
  ), latest as (
    select distinct on (e.application_id,e.job_requirement_id) e.application_id,e.job_requirement_id,e.status
      from public.requirement_evaluations e join scoped s on s.id=e.application_id
      order by e.application_id,e.job_requirement_id,e.analysis_version desc
  )
  select jsonb_build_object(
    'applications',(select count(*) from scoped),
    'avg_unresolved',(select coalesce(round(avg(unresolved)::numeric,1),0) from (
      select s.id,count(l.status) filter(where l.status in ('PARTIAL','UNVERIFIED','UNKNOWN','CONTRADICTORY')) unresolved
        from scoped s left join latest l on l.application_id=s.id group by s.id) x),
    'evidence_resolution_rate',(select coalesce(round(100.0*count(*) filter(where status in ('VERIFIED','SUPPORTED'))/nullif(count(*),0),1),0) from latest),
    'avg_requests',(select coalesce(round(avg(requests)::numeric,1),0) from (
      select s.id,count(r.id) requests from scoped s left join public.evidence_requests r
        on r.application_id=s.id group by s.id) x),
    'cv_correction_rate',(select coalesce(round(100.0*count(*) filter(where i.candidate_corrections<>'{}'::jsonb)/nullif(count(*),0),1),0)
      from public.application_cv_interpretations i join scoped s on s.id=i.application_id),
    'challenge_acceptance_rate',(select coalesce(round(100.0*count(*) filter(where c.status in ('ACCEPTED','PARTIALLY_ACCEPTED'))/
      nullif(count(*) filter(where c.status in ('ACCEPTED','PARTIALLY_ACCEPTED','DECLINED')),0),1),0)
      from public.candidate_challenges c join scoped s on s.id=c.application_id),
    'assessments_avoided',(select count(*) from latest l where l.status in ('VERIFIED','SUPPORTED')
      and not exists(select 1 from public.assessments a where a.application_id=l.application_id
        and a.requirement_id=l.job_requirement_id)),
    'avg_completion_days',(select coalesce(round(avg(extract(epoch from(updated_at-applied_at))/86400)::numeric,1),0)
      from scoped where stage in ('HIRED','REJECTED','WITHDRAWN')),
    'avg_first_hr_review_days',(select coalesce(round(avg(extract(epoch from(r.reviewed_at-s.applied_at))/86400)::numeric,1),0)
      from scoped s join public.hr_application_reviews r on r.application_id=s.id),
    'stage_wait_days',(select coalesce(jsonb_agg(jsonb_build_object('stage',stage,'avg_days',avg_days)
      order by avg_days desc),'[]'::jsonb) from (select stage,
        round(avg(extract(epoch from(changed_at-entered_at))/86400)::numeric,1) avg_days
        from (select h.from_stage::text stage,h.changed_at,
          coalesce(lag(h.changed_at) over(partition by h.application_id order by h.changed_at),s.applied_at) entered_at
          from public.application_stage_history h join scoped s on s.id=h.application_id) spans
        where stage is not null group by stage) waits),
    'hidden_capabilities_recovered',(select count(*) from public.candidate_capability_suggestions c
      join scoped s on s.id=c.application_id where c.status='CONFIRMED')
  ) into result;
  return result;
end $$;
revoke all on function public.hr_evidence_process_analytics() from public,anon;
grant execute on function public.hr_evidence_process_analytics() to authenticated;
