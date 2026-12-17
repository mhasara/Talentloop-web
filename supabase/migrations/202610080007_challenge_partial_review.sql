alter table public.candidate_challenges drop constraint candidate_challenges_status_check;
alter table public.candidate_challenges drop constraint candidate_challenges_check;
alter table public.candidate_challenges add constraint candidate_challenges_status_check
  check(status in ('OPEN','ACCEPTED','PARTIALLY_ACCEPTED','DECLINED','WITHDRAWN'));
alter table public.candidate_challenges add constraint candidate_challenges_review_check
  check((status in ('ACCEPTED','PARTIALLY_ACCEPTED','DECLINED') and reviewed_by is not null
    and reviewed_at is not null and resolution is not null)
    or (status in ('OPEN','WITHDRAWN') and reviewed_by is null and reviewed_at is null));

create function public.review_candidate_challenge_v2(p_challenge uuid,p_status text,p_resolution text)
returns void language plpgsql security definer set search_path='' as $$
declare target public.candidate_challenges%rowtype;
begin
  select * into target from public.candidate_challenges where id=p_challenge and status='OPEN' for update;
  if target.id is null or not public.can_review_application(target.application_id) then
    raise exception 'Open challenge outside HR scope' using errcode='42501';
  end if;
  if p_status not in ('ACCEPTED','PARTIALLY_ACCEPTED','DECLINED')
    or length(btrim(coalesce(p_resolution,''))) not between 20 and 4000 then
    raise exception 'Challenge conclusion and explanation required' using errcode='22023';
  end if;
  update public.candidate_challenges set status=p_status,resolution=btrim(p_resolution),
    reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now() where id=p_challenge;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','CANDIDATE_CHALLENGE_REVIEWED','candidate_challenge',p_challenge::text,
      jsonb_build_object('application_id',target.application_id,'status',p_status));
end $$;
revoke all on function public.review_candidate_challenge_v2(uuid,text,text) from public,anon;
grant execute on function public.review_candidate_challenge_v2(uuid,text,text) to authenticated;
