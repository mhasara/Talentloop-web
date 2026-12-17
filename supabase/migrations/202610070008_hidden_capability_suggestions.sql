create table public.candidate_capability_suggestions (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  application_id uuid not null references public.applications(id) on delete cascade,
  library_id uuid not null references public.candidate_evidence_library(id) on delete restrict,
  capability text not null check (length(btrim(capability)) between 3 and 160),
  rationale text not null check (length(btrim(rationale)) between 10 and 500),
  status text not null default 'SUGGESTED' check (status in ('SUGGESTED','CONFIRMED','IGNORED')),
  provider text not null,
  model text not null,
  prompt_version text not null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique(candidate_id,application_id,library_id,capability)
);
create index candidate_capability_suggestions_candidate on public.candidate_capability_suggestions(candidate_id,status,created_at desc);
alter table public.candidate_capability_suggestions enable row level security;
revoke all on public.candidate_capability_suggestions from anon,authenticated;
grant select on public.candidate_capability_suggestions to authenticated;
create policy "candidate reads own capability suggestions" on public.candidate_capability_suggestions
  for select to authenticated using (public.is_candidate_owner(candidate_id));

create function public.decide_candidate_capability_suggestion(p_id uuid,p_confirm boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare suggestion public.candidate_capability_suggestions%rowtype;
  source public.candidate_evidence_library%rowtype; claim_id uuid;
begin
  select s.* into suggestion from public.candidate_capability_suggestions s
    join public.candidates c on c.id=s.candidate_id
    where s.id=p_id and s.status='SUGGESTED' and c.auth_user_id=auth.uid()
      and c.privacy_status='ACTIVE' for update of s;
  if not found then raise exception 'Suggestion unavailable' using errcode='42501'; end if;
  select * into source from public.candidate_evidence_library where id=suggestion.library_id;
  if not found or source.candidate_id<>suggestion.candidate_id then
    raise exception 'Evidence source unavailable' using errcode='42501';
  end if;
  if p_confirm then
    insert into public.candidate_claims(candidate_id,application_id,capability,claim_text,source_type,source_reference)
      values(suggestion.candidate_id,suggestion.application_id,suggestion.capability,
        source.description,case when source.evidence_type='DOCUMENT' then 'WRITTEN_EXPLANATION' else source.evidence_type end,
        left(coalesce(source.evidence_url,source.title),500)) returning id into claim_id;
  end if;
  update public.candidate_capability_suggestions set status=case when p_confirm then 'CONFIRMED' else 'IGNORED' end,
    decided_at=now() where id=p_id;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'CANDIDATE','CAPABILITY_SUGGESTION_DECIDED','candidate_capability_suggestion',p_id::text,
      jsonb_build_object('confirmed',p_confirm,'claim_id',claim_id));
  return claim_id;
end $$;
revoke all on function public.decide_candidate_capability_suggestion(uuid,boolean) from public,anon;
grant execute on function public.decide_candidate_capability_suggestion(uuid,boolean) to authenticated;
