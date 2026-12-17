alter table public.evidence_requests add column request_reason text
  check(request_reason is null or length(btrim(request_reason)) between 10 and 2000);
alter table public.evidence_requests add column acceptable_response_types text[] not null default array['WRITTEN_EXPLANATION'];
alter table public.evidence_requests add column visibility text not null default 'CANDIDATE'
  check(visibility='CANDIDATE');
alter table public.evidence_requests drop constraint evidence_requests_status_check;
alter table public.evidence_requests add constraint evidence_requests_status_check
  check(status in ('OPEN','RESPONDED','SUBMITTED','UNDER_REVIEW','CLOSED','RESOLVED','CANCELLED'));
alter table public.evidence_requests add constraint evidence_requests_response_types_check
  check(cardinality(acceptable_response_types) between 1 and 8);

create function public.request_candidate_evidence_v2(p_application uuid,p_requirement uuid,
  p_text text,p_reason text,p_types text[],p_due timestamptz default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.can_review_application(p_application) or
    not public.requirement_in_application(p_application,p_requirement) then
    raise exception 'Application outside HR scope' using errcode='42501';
  end if;
  if length(btrim(coalesce(p_text,''))) not between 10 and 2000
    or length(btrim(coalesce(p_reason,''))) not between 10 and 2000
    or cardinality(coalesce(p_types,'{}'::text[])) not between 1 and 8
    or exists(select 1 from unnest(p_types) response_type where response_type not in
      ('PROJECT','GITHUB','PORTFOLIO','CERTIFICATE','DOCUMENT','PROJECT_REPORT','WORK_SAMPLE','WRITTEN_EXPLANATION'))
    or (p_due is not null and p_due<=now()) then
    raise exception 'Valid focused request required' using errcode='22023';
  end if;
  if exists(select 1 from public.evidence_requests where application_id=p_application
    and requirement_id=p_requirement and status in ('OPEN','SUBMITTED','UNDER_REVIEW','RESPONDED')) then
    raise exception 'An active request already exists for this requirement' using errcode='22023';
  end if;
  insert into public.evidence_requests(application_id,requirement_id,request_text,request_reason,
    acceptable_response_types,due_at,requested_by)
    values(p_application,p_requirement,btrim(p_text),btrim(p_reason),p_types,p_due,auth.uid())
    returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','EVIDENCE_REQUESTED','evidence_request',result::text,
      jsonb_build_object('application_id',p_application,'requirement_id',p_requirement));
  return result;
end $$;
revoke all on function public.request_candidate_evidence_v2(uuid,uuid,text,text,text[],timestamptz) from public,anon;
grant execute on function public.request_candidate_evidence_v2(uuid,uuid,text,text,text[],timestamptz) to authenticated;

create function public.mark_evidence_request_submitted() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.requirement_id is not null then
    update public.evidence_requests set status='SUBMITTED',updated_at=now()
      where application_id=new.application_id and requirement_id=new.requirement_id and status='OPEN';
  end if;
  return new;
end $$;
revoke all on function public.mark_evidence_request_submitted() from public;
create trigger evidence_submission_updates_request after insert on public.candidate_evidence
  for each row execute function public.mark_evidence_request_submitted();

create function public.mark_library_response_submitted() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.evidence_requests set status='SUBMITTED',updated_at=now()
    where application_id=new.application_id and requirement_id=new.requirement_id and status='OPEN';
  return new;
end $$;
revoke all on function public.mark_library_response_submitted() from public;
create trigger library_link_updates_request after insert or update on public.candidate_evidence_library_links
  for each row execute function public.mark_library_response_submitted();

create function public.review_evidence_request(p_request uuid,p_status text,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare old_state text; application_uuid uuid;
begin
  select status,application_id into old_state,application_uuid from public.evidence_requests
    where id=p_request for update;
  if application_uuid is null or not public.can_review_application(application_uuid) then
    raise exception 'Request outside HR scope' using errcode='42501';
  end if;
  if length(btrim(coalesce(p_reason,''))) not between 10 and 2000
    or not ((old_state='OPEN' and p_status='CANCELLED')
      or (old_state in ('SUBMITTED','RESPONDED') and p_status in ('UNDER_REVIEW','RESOLVED'))
      or (old_state='UNDER_REVIEW' and p_status='RESOLVED')) then
    raise exception 'Invalid request transition or rationale' using errcode='22023';
  end if;
  update public.evidence_requests set status=p_status,updated_at=now(),
    closed_at=case when p_status in ('RESOLVED','CANCELLED') then now() else null end
    where id=p_request;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','EVIDENCE_REQUEST_REVIEWED','evidence_request',p_request::text,
      jsonb_build_object('status',p_status,'reason',btrim(p_reason)));
end $$;
revoke all on function public.review_evidence_request(uuid,text,text) from public,anon;
grant execute on function public.review_evidence_request(uuid,text,text) to authenticated;
