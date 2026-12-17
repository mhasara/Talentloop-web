-- Candidate clarification checkpoint. Evaluations remain append-only.
create table public.ai_decision_checkpoints (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  job_requirement_id uuid not null references public.job_requirements(id),
  requirement_evaluation_id uuid not null references public.requirement_evaluations(id),
  status text not null default 'OPEN' check (status in ('OPEN','VIEWED','RESPONDED','UNDER_REVIEW','RESOLVED','EXPIRED','CANCELLED')),
  trigger_reason text not null,
  candidate_visible_summary text not null,
  uncertainty_summary text not null,
  importance text not null check (importance in ('HIGH','CRITICAL')),
  candidate_confirmed boolean not null default false,
  analysis_attempts integer not null default 0 check (analysis_attempts between 0 and 3),
  resolution_outcome text check (resolution_outcome in ('NO_CHANGE','EVIDENCE_ADDED','INTERPRETATION_UPDATED','HUMAN_REVIEW_REQUIRED')),
  created_at timestamptz not null default now(), viewed_at timestamptz,
  responded_at timestamptz, resolved_at timestamptz, expires_at timestamptz,
  updated_at timestamptz not null default now()
);
create unique index ai_decision_checkpoints_one_active on public.ai_decision_checkpoints(application_id,job_requirement_id)
  where status in ('OPEN','VIEWED','RESPONDED','UNDER_REVIEW');
create index ai_decision_checkpoints_candidate on public.ai_decision_checkpoints(candidate_id,status,importance,created_at desc);
create index ai_decision_checkpoints_application on public.ai_decision_checkpoints(application_id,created_at desc);

create table public.checkpoint_responses (
  id uuid primary key default gen_random_uuid(),
  checkpoint_id uuid not null references public.ai_decision_checkpoints(id) on delete cascade,
  candidate_id uuid not null references public.candidates(id),
  response_type text not null check (response_type in ('CLARIFICATION','EXISTING_EVIDENCE','NEW_EVIDENCE','CONFIRM_INTERPRETATION')),
  clarification_text text check (clarification_text is null or length(btrim(clarification_text)) between 10 and 3000),
  candidate_evidence_id uuid references public.candidate_evidence(id),
  created_at timestamptz not null default now()
);
create unique index checkpoint_responses_one on public.checkpoint_responses(checkpoint_id);
create index checkpoint_responses_candidate on public.checkpoint_responses(candidate_id,created_at desc);

alter table public.ai_decision_checkpoints enable row level security;
alter table public.checkpoint_responses enable row level security;
revoke all on public.ai_decision_checkpoints,public.checkpoint_responses from anon,authenticated;
grant select on public.ai_decision_checkpoints,public.checkpoint_responses to authenticated;
grant select,insert,update on public.ai_decision_checkpoints,public.checkpoint_responses to service_role;
create policy "candidate or scoped hr reads checkpoints" on public.ai_decision_checkpoints for select to authenticated
  using (public.is_candidate_owner(candidate_id) or public.can_review_application(application_id));
create policy "candidate or scoped hr reads checkpoint responses" on public.checkpoint_responses for select to authenticated
  using (exists(select 1 from public.ai_decision_checkpoints c where c.id=checkpoint_id
    and (public.is_candidate_owner(c.candidate_id) or public.can_review_application(c.application_id))));

create function public.create_ai_decision_checkpoint() returns trigger language plpgsql security definer set search_path='' as $$
declare requirement public.job_requirements%rowtype; app public.applications%rowtype; previous public.ai_decision_checkpoints%rowtype; checkpoint_id uuid;
begin
  if new.source <> 'AI' or new.status not in ('PARTIAL','UNVERIFIED','UNKNOWN','CONTRADICTORY')
    or new.recommended_action in ('NO_ACTION','REVIEW_WITH_HR','RESOLVE_IN_INTERVIEW') then return new; end if;
  select * into requirement from public.job_requirements where id=new.job_requirement_id;
  select * into app from public.applications where id=new.application_id;
  if requirement.importance not in ('HIGH','CRITICAL') or requirement.category in ('LICENSING','WORK_AUTHORIZATION','LEGAL','COMPLIANCE')
    or app.stage::text in ('HIRED','REJECTED','WITHDRAWN') then return new; end if;
  select * into previous from public.ai_decision_checkpoints where application_id=new.application_id and job_requirement_id=new.job_requirement_id
    and status in ('OPEN','VIEWED','RESPONDED','UNDER_REVIEW') limit 1;
  if found then return new; end if;
  insert into public.ai_decision_checkpoints(application_id,candidate_id,job_requirement_id,requirement_evaluation_id,
    trigger_reason,candidate_visible_summary,uncertainty_summary,importance)
    values(new.application_id,app.candidate_id,new.job_requirement_id,new.id,
      'Important requirement needs candidate clarification',
      'The current information does not fully clarify this requirement.',
      coalesce(nullif(btrim(new.uncertainty_summary),''),'Additional information may help HR review this requirement.'),requirement.importance)
    returning id into checkpoint_id;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(null,'SYSTEM','CHECKPOINT_CREATED','ai_decision_checkpoint',checkpoint_id::text,
      jsonb_build_object('application_id',new.application_id,'evaluation_id',new.id,'status',new.status));
  return new;
end $$;
revoke all on function public.create_ai_decision_checkpoint() from public;
create trigger create_ai_decision_checkpoint after insert on public.requirement_evaluations
  for each row execute function public.create_ai_decision_checkpoint();

create function public.view_decision_checkpoint(p_checkpoint uuid) returns void language plpgsql security definer set search_path='' as $$
declare target public.ai_decision_checkpoints%rowtype;
begin
  select * into target from public.ai_decision_checkpoints where id=p_checkpoint for update;
  if not found or not public.is_candidate_owner(target.candidate_id) then raise exception 'Checkpoint unavailable' using errcode='42501'; end if;
  if target.status='OPEN' then
    update public.ai_decision_checkpoints set status='VIEWED',viewed_at=now(),updated_at=now() where id=p_checkpoint;
    insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
      values(auth.uid(),'USER','CHECKPOINT_VIEWED','ai_decision_checkpoint',p_checkpoint::text,jsonb_build_object('application_id',target.application_id));
  end if;
end $$;
revoke all on function public.view_decision_checkpoint(uuid) from public,anon;
grant execute on function public.view_decision_checkpoint(uuid) to authenticated;

create function public.respond_to_decision_checkpoint(p_checkpoint uuid,p_type text,p_text text default null,p_evidence uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare target public.ai_decision_checkpoints%rowtype; result uuid;
begin
  select * into target from public.ai_decision_checkpoints where id=p_checkpoint for update;
  if not found or not public.is_candidate_owner(target.candidate_id) then raise exception 'Checkpoint unavailable' using errcode='42501'; end if;
  if target.status not in ('OPEN','VIEWED') or (target.expires_at is not null and target.expires_at<=now()) then
    raise exception 'Clarification window is closed' using errcode='22023'; end if;
  if p_type not in ('CLARIFICATION','EXISTING_EVIDENCE','NEW_EVIDENCE','CONFIRM_INTERPRETATION')
    or (p_type='CLARIFICATION' and length(btrim(coalesce(p_text,''))) not between 10 and 3000)
    or (p_type<>'CLARIFICATION' and p_text is not null)
    or (p_type in ('EXISTING_EVIDENCE','NEW_EVIDENCE') and p_evidence is null)
    or (p_type='CONFIRM_INTERPRETATION' and p_evidence is not null) then
    raise exception 'Invalid clarification' using errcode='22023'; end if;
  if p_evidence is not null and not exists(select 1 from public.candidate_evidence e
      where e.id=p_evidence and e.application_id=target.application_id and e.requirement_id=target.job_requirement_id
        and e.submitted_by=auth.uid()) then raise exception 'Evidence unavailable' using errcode='42501'; end if;
  insert into public.checkpoint_responses(checkpoint_id,candidate_id,response_type,clarification_text,candidate_evidence_id)
    values(p_checkpoint,target.candidate_id,p_type,nullif(btrim(coalesce(p_text,'')),''),p_evidence) returning id into result;
  update public.ai_decision_checkpoints set status=case when p_type='CONFIRM_INTERPRETATION' then 'RESOLVED' else 'UNDER_REVIEW' end,
    candidate_confirmed=(p_type='CONFIRM_INTERPRETATION'),resolution_outcome=case when p_type='CONFIRM_INTERPRETATION' then 'NO_CHANGE' else null end,
    responded_at=now(),resolved_at=case when p_type='CONFIRM_INTERPRETATION' then now() else null end,updated_at=now() where id=p_checkpoint;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','CHECKPOINT_RESPONDED','ai_decision_checkpoint',p_checkpoint::text,
      jsonb_build_object('application_id',target.application_id,'response_type',p_type,'previous_state',target.status));
  return result;
end $$;
revoke all on function public.respond_to_decision_checkpoint(uuid,text,text,uuid) from public,anon;
grant execute on function public.respond_to_decision_checkpoint(uuid,text,text,uuid) to authenticated;

-- Persist validated requirement drafts as advisory evaluation versions. The
-- checkpoint trigger above only considers these AI versions, never HR decisions.
create function public.persist_ai_requirement_evaluations() returns trigger language plpgsql security definer set search_path='' as $$
declare finding jsonb; next_version integer; state text; requirement_id uuid;
begin
  if new.status <> 'NEEDS_REVIEW' or old.status = 'NEEDS_REVIEW' or new.service <> 'REQUIREMENT_EVALUATION' then return new; end if;
  for finding in select value from jsonb_array_elements(coalesce(new.output->'findings','[]'::jsonb)) loop
    if (finding->>'requirement_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then continue; end if;
    requirement_id := (finding->>'requirement_id')::uuid;
    state := finding->>'status';
    if state not in ('SUPPORTED','PARTIAL','UNVERIFIED','UNKNOWN','CONTRADICTORY')
      or not public.requirement_in_application(new.application_id,requirement_id) then continue; end if;
    select coalesce(max(analysis_version),0)+1 into next_version from public.requirement_evaluations
      where application_id=new.application_id and job_requirement_id=requirement_id;
    insert into public.requirement_evaluations(application_id,job_requirement_id,status,reason,evidence_strength,
      uncertainty_summary,recommended_action,human_review_required,analysis_version,source)
      values(new.application_id,requirement_id,state,
        left(coalesce(nullif(btrim(finding->>'evidence'),''),nullif(btrim(finding->>'claim'),''),'Evidence needs human review.'),4000),
        case when state='SUPPORTED' then 'MODERATE' else 'WEAK' end,
        left(coalesce(nullif(btrim(finding->>'uncertainty'),''),'Additional information may help clarify this requirement.'),2000),
        case when state='SUPPORTED' then 'NO_ACTION' else 'WRITE_EXPLANATION' end,true,next_version,'AI');
  end loop;
  return new;
end $$;
revoke all on function public.persist_ai_requirement_evaluations() from public;
create trigger persist_ai_requirement_evaluations after update of status on public.ai_analysis_runs
  for each row execute function public.persist_ai_requirement_evaluations();

create function public.finish_decision_checkpoint_analysis(p_checkpoint uuid,p_output jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare target public.ai_decision_checkpoints%rowtype; next_version integer; result uuid; state text;
begin
  if current_setting('request.jwt.claim.role',true) is distinct from 'service_role' then
    raise exception 'Trusted service required' using errcode='42501'; end if;
  select * into target from public.ai_decision_checkpoints where id=p_checkpoint for update;
  if not found or target.status<>'UNDER_REVIEW' then raise exception 'Checkpoint unavailable' using errcode='22023'; end if;
  state:=p_output->>'status';
  if state not in ('SUPPORTED','PARTIAL','UNVERIFIED','UNKNOWN','CONTRADICTORY')
    or length(btrim(coalesce(p_output->>'reason',''))) not between 10 and 4000
    or length(coalesce(p_output->>'uncertainty',''))>2000
    or jsonb_typeof(p_output->'supportingEvidenceIds')<>'array'
    or jsonb_array_length(p_output->'supportingEvidenceIds')>10
    or (p_output->>'humanReviewRequired')::boolean is distinct from true then
    raise exception 'Invalid analysis' using errcode='22023'; end if;
  perform 1 from public.applications where id=target.application_id for update;
  select coalesce(max(analysis_version),0)+1 into next_version from public.requirement_evaluations
    where application_id=target.application_id and job_requirement_id=target.job_requirement_id;
  insert into public.requirement_evaluations(application_id,job_requirement_id,status,reason,evidence_strength,
    uncertainty_summary,recommended_action,human_review_required,analysis_version,source)
    values(target.application_id,target.job_requirement_id,state,btrim(p_output->>'reason'),
      case when state='SUPPORTED' then 'MODERATE' else 'WEAK' end,
      nullif(btrim(coalesce(p_output->>'uncertainty','')),''),
      case when state='SUPPORTED' then 'NO_ACTION' else 'REVIEW_WITH_HR' end,true,next_version,'AI') returning id into result;
  update public.ai_decision_checkpoints set status=case when state='SUPPORTED' then 'RESOLVED' else 'UNDER_REVIEW' end,
    resolution_outcome=case when state='SUPPORTED' then 'EVIDENCE_ADDED' else 'HUMAN_REVIEW_REQUIRED' end,
    resolved_at=case when state='SUPPORTED' then now() else null end,updated_at=now() where id=p_checkpoint;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(null,'SYSTEM','CHECKPOINT_REANALYZED','ai_decision_checkpoint',p_checkpoint::text,
      jsonb_build_object('application_id',target.application_id,'previous_evaluation_id',target.requirement_evaluation_id,
        'new_evaluation_id',result,'new_status',state));
  return result;
end $$;
revoke all on function public.finish_decision_checkpoint_analysis(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.finish_decision_checkpoint_analysis(uuid,jsonb) to service_role;
