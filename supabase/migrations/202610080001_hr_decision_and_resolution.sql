-- HR decisions and manual evidence resolutions remain append-only and HR-only.
create table public.hr_decision_ledger (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  decision text not null check (decision in ('SHORTLIST','INTERVIEW','OFFER','REJECT')),
  decision_by uuid not null references public.staff_profiles(user_id),
  decided_at timestamptz not null default now(),
  reason text not null check (length(btrim(reason)) between 20 and 3000),
  evidence_considered uuid[] not null default '{}',
  remaining_uncertainty text not null check (length(btrim(remaining_uncertainty)) between 10 and 3000),
  private_hr_notes text check (private_hr_notes is null or length(private_hr_notes)<=4000)
);
create index hr_decision_ledger_application on public.hr_decision_ledger(application_id,decided_at desc);
alter table public.hr_decision_ledger enable row level security;
revoke all on public.hr_decision_ledger from anon,authenticated;
grant select on public.hr_decision_ledger to authenticated;
create policy "scoped HR reads decision ledger" on public.hr_decision_ledger
  for select to authenticated using (public.can_review_application(application_id));

create function public.record_hr_decision(p_application uuid,p_decision text,p_reason text,
  p_evidence uuid[],p_uncertainty text,p_private_notes text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare target_stage public.application_stage; result uuid; current_stage public.application_stage;
begin
  if not public.can_review_application(p_application) then
    raise exception 'Application outside HR scope' using errcode='42501';
  end if;
  target_stage:=case p_decision when 'SHORTLIST' then 'SHORTLISTED'::public.application_stage
    when 'INTERVIEW' then 'INTERVIEW'::public.application_stage
    when 'OFFER' then 'OFFER'::public.application_stage
    when 'REJECT' then 'REJECTED'::public.application_stage else null end;
  if target_stage is null or length(btrim(coalesce(p_reason,''))) not between 20 and 2000
    or length(btrim(coalesce(p_uncertainty,''))) not between 10 and 3000
    or length(coalesce(p_private_notes,''))>4000
    or coalesce(array_length(p_evidence,1),0)>50
    or exists(select 1 from unnest(coalesce(p_evidence,'{}'::uuid[])) evidence_id
      where not exists(select 1 from public.requirement_evaluations e
        where e.id=evidence_id and e.application_id=p_application)) then
    raise exception 'Invalid decision evidence or rationale' using errcode='22023';
  end if;
  select stage into current_stage from public.applications where id=p_application for update;
  if current_stage is null then raise exception 'Application unavailable' using errcode='42501'; end if;
  perform public.move_application(p_application,target_stage,btrim(p_reason));
  insert into public.hr_decision_ledger(application_id,decision,decision_by,reason,
    evidence_considered,remaining_uncertainty,private_hr_notes)
    values(p_application,p_decision,auth.uid(),btrim(p_reason),
      coalesce(p_evidence,'{}'::uuid[]),btrim(p_uncertainty),nullif(btrim(coalesce(p_private_notes,'')),''))
    returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','HR_DECISION_RECORDED','hr_decision_ledger',result::text,
      jsonb_build_object('application_id',p_application,'decision',p_decision));
  return result;
end $$;
revoke all on function public.record_hr_decision(uuid,text,text,uuid[],text,text) from public,anon;
grant execute on function public.record_hr_decision(uuid,text,text,uuid[],text,text) to authenticated;

create function public.resolve_requirement_manually(p_application uuid,p_requirement uuid,
  p_status text,p_reason text,p_uncertainty text)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; next_version integer;
begin
  if not public.can_review_application(p_application) or
    not public.requirement_in_application(p_application,p_requirement) then
    raise exception 'Requirement outside HR scope' using errcode='42501';
  end if;
  if p_status not in ('VERIFIED','SUPPORTED','PARTIAL','UNVERIFIED','UNKNOWN','CONTRADICTORY')
    or length(btrim(coalesce(p_reason,''))) not between 20 and 4000
    or length(btrim(coalesce(p_uncertainty,''))) not between 3 and 2000 then
    raise exception 'Human resolution needs a state and reason' using errcode='22023';
  end if;
  perform 1 from public.applications where id=p_application for update;
  select coalesce(max(analysis_version),0)+1 into next_version from public.requirement_evaluations
    where application_id=p_application and job_requirement_id=p_requirement;
  insert into public.requirement_evaluations(application_id,job_requirement_id,status,reason,
    evidence_strength,uncertainty_summary,recommended_action,human_review_required,
    analysis_version,source)
    values(p_application,p_requirement,p_status,btrim(p_reason),
      case when p_status='VERIFIED' then 'STRONG' when p_status='SUPPORTED' then 'MODERATE' else 'WEAK' end,
      btrim(p_uncertainty),case when p_status in ('VERIFIED','SUPPORTED') then 'NO_ACTION'
        else 'REVIEW_WITH_HR' end,false,next_version,'HR') returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','HR_REQUIREMENT_RESOLVED','requirement_evaluation',result::text,
      jsonb_build_object('application_id',p_application,'requirement_id',p_requirement,'status',p_status));
  return result;
end $$;
revoke all on function public.resolve_requirement_manually(uuid,uuid,text,text,text) from public,anon;
grant execute on function public.resolve_requirement_manually(uuid,uuid,text,text,text) to authenticated;
