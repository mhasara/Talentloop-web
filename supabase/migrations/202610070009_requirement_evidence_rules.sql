alter table public.job_requirements
  add column category text not null default 'OTHER'
    check (category in ('TECHNICAL','EXPERIENCE','EDUCATION','CERTIFICATION','LICENSING','WORK_AUTHORIZATION','LEGAL','COMPLIANCE','OTHER')),
  add column importance text not null default 'HIGH'
    check (importance in ('LOW','MEDIUM','HIGH','CRITICAL')),
  add column evidence_expectations text not null default ''
    check (length(evidence_expectations)<=2000),
  add column allows_equivalent_evidence boolean not null default false,
  add column resolution_strategy text not null default 'HR_REVIEW'
    check (resolution_strategy in ('REQUEST_EVIDENCE','FOCUSED_ASSESSMENT','INTERVIEW','HR_REVIEW')),
  add constraint job_requirements_equivalence_safety
    check (not allows_equivalent_evidence or category not in ('LICENSING','WORK_AUTHORIZATION','LEGAL','COMPLIANCE'));

create function public.save_hr_requirement_evidence_rule(p_requirement uuid,p_category text,p_importance text,
  p_expectations text,p_equivalent boolean,p_strategy text)
returns void language plpgsql security definer set search_path='' as $$
declare vacancy_id uuid;
begin
  select r.vacancy_id into vacancy_id from public.job_requirements r where r.id=p_requirement and r.is_active;
  if vacancy_id is null or not public.can_manage_vacancy(vacancy_id) then
    raise exception 'Requirement outside HR scope' using errcode='42501';
  end if;
  if p_category not in ('TECHNICAL','EXPERIENCE','EDUCATION','CERTIFICATION','LICENSING','WORK_AUTHORIZATION','LEGAL','COMPLIANCE','OTHER')
    or p_importance not in ('LOW','MEDIUM','HIGH','CRITICAL')
    or length(coalesce(p_expectations,''))>2000
    or p_strategy not in ('REQUEST_EVIDENCE','FOCUSED_ASSESSMENT','INTERVIEW','HR_REVIEW')
    or (coalesce(p_equivalent,false) and p_category in ('LICENSING','WORK_AUTHORIZATION','LEGAL','COMPLIANCE')) then
    raise exception 'Invalid requirement evidence rule' using errcode='22023';
  end if;
  update public.job_requirements set category=p_category,importance=p_importance,
    evidence_expectations=btrim(coalesce(p_expectations,'')),
    allows_equivalent_evidence=coalesce(p_equivalent,false),resolution_strategy=p_strategy,updated_at=now()
    where id=p_requirement;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','HR_REQUIREMENT_EVIDENCE_RULE_UPDATED','job_requirement',p_requirement::text,
      jsonb_build_object('category',p_category,'importance',p_importance,'equivalent',p_equivalent));
end $$;
revoke all on function public.save_hr_requirement_evidence_rule(uuid,text,text,text,boolean,text) from public,anon;
grant execute on function public.save_hr_requirement_evidence_rule(uuid,text,text,text,boolean,text) to authenticated;
