-- Candidate access status remains separate from staff account administration.
create function public.admin_set_candidate_access(p_user uuid,p_active boolean)
returns void language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); candidate_id uuid; previous text; next_status text;
begin
  if public.current_staff_role() is distinct from 'SUPER_ADMIN' then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  select id,privacy_status into candidate_id,previous from public.candidates
    where auth_user_id=p_user and privacy_status in ('ACTIVE','RESTRICTED') for update;
  if candidate_id is null then raise exception 'Candidate account unavailable'; end if;
  next_status:=case when p_active then 'ACTIVE' else 'RESTRICTED' end;
  if previous=next_status then return; end if;
  update public.candidates set privacy_status=next_status,updated_at=now() where id=candidate_id;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(actor,'USER','CANDIDATE_ACCESS_CHANGED','candidate',candidate_id::text,
      jsonb_build_object('before',previous,'after',next_status));
end $$;
revoke all on function public.admin_set_candidate_access(uuid,boolean) from public,anon;
grant execute on function public.admin_set_candidate_access(uuid,boolean) to authenticated;
