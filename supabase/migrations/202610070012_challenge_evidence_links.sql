create table public.candidate_challenge_evidence (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.candidate_challenges(id) on delete cascade,
  library_id uuid not null references public.candidate_evidence_library(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(challenge_id,library_id)
);
create index candidate_challenge_evidence_library on public.candidate_challenge_evidence(library_id,created_at);
alter table public.candidate_challenge_evidence enable row level security;
revoke all on public.candidate_challenge_evidence from anon,authenticated;
grant select on public.candidate_challenge_evidence to authenticated;
create policy "candidate or scoped HR reads challenge evidence" on public.candidate_challenge_evidence
  for select to authenticated using (exists(select 1 from public.candidate_challenges c
    join public.applications a on a.id=c.application_id where c.id=challenge_id
      and (public.is_candidate_owner(a.candidate_id) or public.can_review_application(a.id))));

create function public.attach_candidate_challenge_evidence(p_challenge uuid,p_library uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare target public.candidate_challenges%rowtype; result uuid;
begin
  select * into target from public.candidate_challenges where id=p_challenge and status='OPEN' for update;
  if not found or not exists(select 1 from public.applications a
      where a.id=target.application_id and a.stage not in ('HIRED','REJECTED','WITHDRAWN')
        and public.is_candidate_owner(a.candidate_id)) then
    raise exception 'Open owned challenge required' using errcode='42501';
  end if;
  perform public.link_candidate_library_item(p_library,target.application_id,target.requirement_id);
  insert into public.candidate_challenge_evidence(challenge_id,library_id)
    values(p_challenge,p_library) on conflict(challenge_id,library_id) do update set library_id=excluded.library_id
    returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'CANDIDATE','CHALLENGE_EVIDENCE_ATTACHED','candidate_challenge_evidence',result::text,
      jsonb_build_object('challenge_id',p_challenge,'library_id',p_library));
  return result;
end $$;
revoke all on function public.attach_candidate_challenge_evidence(uuid,uuid) from public,anon;
grant execute on function public.attach_candidate_challenge_evidence(uuid,uuid) to authenticated;
