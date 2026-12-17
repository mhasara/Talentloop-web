alter table public.assessments add column assignment_reason text
  check (assignment_reason is null or length(btrim(assignment_reason)) between 20 and 1000);

create function public.assign_candidate_assessment_v2(p_application uuid,p_requirement uuid,
  p_instructions text,p_reason text,p_due timestamptz default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); result uuid; target public.job_requirements%rowtype; current_status text;
begin
  if not public.can_review_application(p_application) or not public.requirement_in_application(p_application,p_requirement) then
    raise exception 'Application outside HR scope' using errcode='42501';
  end if;
  select * into target from public.job_requirements where id=p_requirement and is_active;
  if not found or target.importance not in ('HIGH','CRITICAL')
    or target.resolution_strategy<>'FOCUSED_ASSESSMENT'
    or target.category in ('LICENSING','WORK_AUTHORIZATION','LEGAL','COMPLIANCE') then
    raise exception 'Assessment is not appropriate for this requirement' using errcode='22023';
  end if;
  select status into current_status from public.requirement_evaluations
    where application_id=p_application and job_requirement_id=p_requirement
    order by analysis_version desc limit 1;
  if current_status in ('VERIFIED','SUPPORTED') then
    raise exception 'Resolved requirements should not be reassessed' using errcode='22023';
  end if;
  if exists(select 1 from public.evidence_requests where application_id=p_application
      and requirement_id=p_requirement and status='OPEN') then
    raise exception 'Resolve the open evidence request before assigning an assessment' using errcode='22023';
  end if;
  if length(btrim(coalesce(p_instructions,''))) not between 20 and 6000
    or length(btrim(coalesce(p_reason,''))) not between 20 and 1000
    or (p_due is not null and p_due<=now()) then
    raise exception 'Focused instructions, candidate-visible reason and future deadline required' using errcode='22023';
  end if;
  insert into public.assessments(application_id,requirement_id,instructions,assignment_reason,due_at,assigned_by)
    values(p_application,p_requirement,btrim(p_instructions),btrim(p_reason),p_due,actor) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(actor,'USER','ASSESSMENT_ASSIGNED','assessment',result::text,
      jsonb_build_object('application_id',p_application,'requirement_id',p_requirement));
  return result;
end $$;
revoke all on function public.assign_candidate_assessment_v2(uuid,uuid,text,text,timestamptz) from public,anon;
grant execute on function public.assign_candidate_assessment_v2(uuid,uuid,text,text,timestamptz) to authenticated;
revoke execute on function public.assign_candidate_assessment(uuid,uuid,text,timestamptz) from authenticated;
