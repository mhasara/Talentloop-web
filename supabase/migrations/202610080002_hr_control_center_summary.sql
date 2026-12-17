-- One scoped snapshot for the HR attention queue; no private candidate fields.
create function public.hr_evidence_control_summary() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if public.current_staff_role() is distinct from 'HR_MANAGER' then
    raise exception 'Active HR access required' using errcode='42501';
  end if;
  return jsonb_build_object(
    'open_jobs',(select count(*) from public.vacancies v where v.status='OPEN' and public.can_manage_vacancy(v.id)),
    'active_applications',(select count(*) from public.applications a where public.can_review_application(a.id)
      and a.stage not in ('HIRED','REJECTED','WITHDRAWN')),
    'evidence_to_review',(select count(*) from public.candidate_evidence e
      where e.status='UNVERIFIED' and public.can_review_application(e.application_id)),
    'open_challenges',(select count(*) from public.candidate_challenges c
      where c.status='OPEN' and public.can_review_application(c.application_id)),
    'ready_for_review',(select count(*) from public.applications a where public.can_review_application(a.id)
      and a.stage in ('SCREENING','SHORTLISTED','FINAL_REVIEW')
      and not exists(select 1 from public.evidence_requests r where r.application_id=a.id and r.status='OPEN')
      and not exists(select 1 from public.candidate_challenges c where c.application_id=a.id and c.status='OPEN')
      and not exists(select 1 from public.assessments s where s.application_id=a.id and s.status in ('ASSIGNED','SUBMITTED'))),
    'ready_applications',(select coalesce(jsonb_agg(jsonb_build_object('application_id',id,
      'candidate',candidate,'job',job,'stage',stage)),'[]'::jsonb) from (
        select a.id,c.full_name candidate,v.title job,a.stage from public.applications a
          join public.candidates c on c.id=a.candidate_id join public.vacancies v on v.id=a.vacancy_id
          where public.can_review_application(a.id) and a.stage in ('SCREENING','SHORTLISTED','FINAL_REVIEW')
            and not exists(select 1 from public.evidence_requests r where r.application_id=a.id and r.status='OPEN')
            and not exists(select 1 from public.candidate_challenges ch where ch.application_id=a.id and ch.status='OPEN')
            and not exists(select 1 from public.assessments s where s.application_id=a.id and s.status in ('ASSIGNED','SUBMITTED'))
          order by a.updated_at desc limit 6) ready),
    'uncertainty',(select coalesce(jsonb_agg(jsonb_build_object('job',job,'requirement',requirement,
      'importance',importance,'unresolved',unresolved) order by unresolved desc),'[]'::jsonb)
      from (select v.title job,r.requirement_text requirement,r.importance,count(*) unresolved
        from public.requirement_evaluations e join public.job_requirements r on r.id=e.job_requirement_id
        join public.applications a on a.id=e.application_id join public.vacancies v on v.id=a.vacancy_id
        where public.can_review_application(a.id) and a.stage not in ('HIRED','REJECTED','WITHDRAWN')
          and e.analysis_version=(select max(last_e.analysis_version) from public.requirement_evaluations last_e
            where last_e.application_id=e.application_id and last_e.job_requirement_id=e.job_requirement_id)
          and e.status in ('PARTIAL','UNVERIFIED','UNKNOWN','CONTRADICTORY')
        group by v.title,r.requirement_text,r.importance order by unresolved desc limit 8) ranked),
    'recent_changes',(select coalesce(jsonb_agg(jsonb_build_object('application_id',application_id,
      'candidate',candidate,'capability',capability,'status',status,'occurred_at',occurred_at)
      order by occurred_at desc),'[]'::jsonb) from (
        select e.application_id,c.full_name candidate,r.requirement_text capability,e.status,e.created_at occurred_at
        from public.requirement_evaluations e join public.applications a on a.id=e.application_id
        join public.candidates c on c.id=a.candidate_id join public.job_requirements r on r.id=e.job_requirement_id
        where public.can_review_application(a.id) order by e.created_at desc limit 8) changes),
    'consistency_alerts',(select coalesce(jsonb_agg(jsonb_build_object('application_id',application_id,
      'candidate',candidate,'requirement',requirement,'uncertainty',uncertainty)),'[]'::jsonb) from (
        select e.application_id,c.full_name candidate,r.requirement_text requirement,
          e.uncertainty_summary uncertainty from public.requirement_evaluations e
          join public.applications a on a.id=e.application_id join public.candidates c on c.id=a.candidate_id
          join public.job_requirements r on r.id=e.job_requirement_id
          where public.can_review_application(a.id) and e.status='CONTRADICTORY'
            and e.analysis_version=(select max(last_e.analysis_version) from public.requirement_evaluations last_e
              where last_e.application_id=e.application_id and last_e.job_requirement_id=e.job_requirement_id)
          order by e.created_at desc limit 6) alerts),
    'overlooked_capabilities',(select coalesce(jsonb_agg(jsonb_build_object('application_id',application_id,
      'candidate',candidate,'capability',capability,'rationale',rationale)),'[]'::jsonb) from (
        select s.application_id,c.full_name candidate,s.capability,s.rationale
        from public.candidate_capability_suggestions s join public.candidates c on c.id=s.candidate_id
        where s.status='CONFIRMED' and public.can_review_application(s.application_id)
        order by s.decided_at desc limit 6) recovered)
  );
end $$;
revoke all on function public.hr_evidence_control_summary() from public,anon;
grant execute on function public.hr_evidence_control_summary() to authenticated;
