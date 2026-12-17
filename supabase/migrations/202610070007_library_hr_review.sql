create function public.review_candidate_library_item(p_library uuid,p_application uuid,p_status text,p_rationale text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.can_review_application(p_application)
    or not exists(select 1 from public.candidate_evidence_library_links
      where library_id=p_library and application_id=p_application) then
    raise exception 'Evidence outside HR scope' using errcode='42501';
  end if;
  if p_status not in ('VERIFIED','REJECTED') or length(btrim(coalesce(p_rationale,''))) not between 20 and 4000 then
    raise exception 'Review status and job-related rationale required' using errcode='22023';
  end if;
  update public.candidate_evidence_library set verification_state=p_status,
    verified_by=auth.uid(),verified_at=now(),verification_rationale=btrim(p_rationale),updated_at=now()
    where id=p_library;
  if not found then raise exception 'Library item unavailable' using errcode='42501'; end if;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','CANDIDATE_LIBRARY_ITEM_REVIEWED','candidate_evidence_library',p_library::text,
      jsonb_build_object('application_id',p_application,'status',p_status));
end $$;
revoke all on function public.review_candidate_library_item(uuid,uuid,text,text) from public,anon;
grant execute on function public.review_candidate_library_item(uuid,uuid,text,text) to authenticated;
