create table public.candidate_requirement_link_suggestions (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  application_id uuid not null references public.applications(id) on delete cascade,
  library_id uuid not null references public.candidate_evidence_library(id) on delete restrict,
  requirement_id uuid not null references public.job_requirements(id) on delete restrict,
  relationship text not null check (relationship in ('RELATED','ALTERNATIVE')),
  rationale text not null check (length(btrim(rationale)) between 10 and 500),
  status text not null default 'SUGGESTED' check (status in ('SUGGESTED','CONFIRMED','IGNORED')),
  provider text not null,
  model text not null,
  prompt_version text not null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  unique(candidate_id,application_id,library_id,requirement_id)
);
create index candidate_requirement_link_suggestions_candidate on public.candidate_requirement_link_suggestions(candidate_id,status,created_at desc);
alter table public.candidate_requirement_link_suggestions enable row level security;
revoke all on public.candidate_requirement_link_suggestions from anon,authenticated;
grant select on public.candidate_requirement_link_suggestions to authenticated;
create policy "candidate reads own semantic link suggestions" on public.candidate_requirement_link_suggestions
  for select to authenticated using (public.is_candidate_owner(candidate_id));

create function public.decide_candidate_requirement_link_suggestion(p_id uuid,p_confirm boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare suggestion public.candidate_requirement_link_suggestions%rowtype; result uuid;
begin
  select s.* into suggestion from public.candidate_requirement_link_suggestions s
    join public.candidates c on c.id=s.candidate_id
    where s.id=p_id and s.status='SUGGESTED' and c.auth_user_id=auth.uid()
      and c.privacy_status='ACTIVE' for update of s;
  if not found then raise exception 'Suggestion unavailable' using errcode='42501'; end if;
  if suggestion.relationship='ALTERNATIVE' and not exists(select 1 from public.job_requirements r
      where r.id=suggestion.requirement_id and r.allows_equivalent_evidence
        and r.category not in ('LICENSING','WORK_AUTHORIZATION','LEGAL','COMPLIANCE')) then
    raise exception 'Alternative evidence is not permitted for this requirement' using errcode='22023';
  end if;
  if p_confirm then
    result:=public.link_candidate_library_item(suggestion.library_id,suggestion.application_id,suggestion.requirement_id);
  end if;
  update public.candidate_requirement_link_suggestions set status=case when p_confirm then 'CONFIRMED' else 'IGNORED' end,
    decided_at=now() where id=p_id;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'CANDIDATE','REQUIREMENT_LINK_SUGGESTION_DECIDED','candidate_requirement_link_suggestion',p_id::text,
      jsonb_build_object('confirmed',p_confirm,'library_link_id',result));
  return result;
end $$;
revoke all on function public.decide_candidate_requirement_link_suggestion(uuid,boolean) from public,anon;
grant execute on function public.decide_candidate_requirement_link_suggestion(uuid,boolean) to authenticated;
