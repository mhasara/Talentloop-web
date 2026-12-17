-- One audited submission may contain a description, an HTTPS link, or one private document.
alter table public.candidate_evidence add column evidence_url text
  check (evidence_url is null or (length(evidence_url) <= 2048 and evidence_url ~* '^https://[^[:space:]/]+(/[^[:space:]]*)?$'));
alter table public.candidate_evidence drop constraint candidate_evidence_check;
alter table public.candidate_evidence add constraint candidate_evidence_has_content
  check (document_id is not null or evidence_text is not null or evidence_url is not null);

create function public.submit_candidate_evidence_v2(
  p_application uuid, p_requirement uuid, p_text text default null,
  p_url text default null, p_document uuid default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); result uuid; normalized_url text := nullif(trim(p_url),'');
  normalized_text text := nullif(trim(p_text),'');
begin
  if actor is null or not exists(select 1 from public.applications a where a.id=p_application
    and a.stage not in ('HIRED','REJECTED','WITHDRAWN') and public.is_candidate_owner(a.candidate_id))
    or not public.requirement_in_application(p_application,p_requirement) then
    raise exception 'Owned active application and requirement required' using errcode='42501';
  end if;
  if normalized_text is not null and length(normalized_text) not between 10 and 6000 then
    raise exception 'Description must contain 10 to 6000 characters';
  end if;
  if normalized_url is not null and (length(normalized_url)>2048 or normalized_url !~* '^https://[^[:space:]/]+(/[^[:space:]]*)?$') then
    raise exception 'A valid HTTPS link is required';
  end if;
  if normalized_text is null and normalized_url is null and p_document is null then
    raise exception 'Add a description, link, or file';
  end if;
  if (select count(*) from public.candidate_evidence e where e.submitted_by=actor
      and e.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Evidence submission limit reached; try again later' using errcode='22023';
  end if;
  if p_document is not null and not exists(select 1 from public.candidate_documents d
    join public.applications a on a.id=p_application
    where d.id=p_document and d.application_id=p_application and d.candidate_id=a.candidate_id
      and d.mime_type='application/pdf' and d.kind='OTHER') then
    raise exception 'Document does not belong to this application' using errcode='42501';
  end if;
  insert into public.candidate_evidence(application_id,requirement_id,evidence_text,evidence_url,document_id,submitted_by)
    values(p_application,p_requirement,normalized_text,normalized_url,p_document,actor) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(actor,'CANDIDATE','CANDIDATE_EVIDENCE_SUBMITTED','candidate_evidence',result::text,
      jsonb_build_object('application_id',p_application,'requirement_id',p_requirement,
        'has_link',normalized_url is not null,'has_document',p_document is not null));
  return result;
end $$;
revoke all on function public.submit_candidate_evidence_v2(uuid,uuid,text,text,uuid) from public,anon;
grant execute on function public.submit_candidate_evidence_v2(uuid,uuid,text,text,uuid) to authenticated;
revoke execute on function public.submit_candidate_evidence(uuid,uuid,text) from authenticated;
grant delete on public.candidate_documents to service_role;
