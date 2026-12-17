-- Preferences belong to a candidate and never determine hiring eligibility.
create table public.candidate_preferences (
  candidate_id uuid primary key references public.candidates(id) on delete cascade,
  career_direction text not null default '' check (length(career_direction) <= 500),
  preferred_technologies text not null default '' check (length(preferred_technologies) <= 500),
  work_arrangement text not null default '' check (length(work_arrangement) <= 500),
  preferred_responsibilities text not null default '' check (length(preferred_responsibilities) <= 1000),
  support_preferences text not null default '' check (length(support_preferences) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.candidate_preferences enable row level security;
revoke all on public.candidate_preferences from anon,authenticated;
grant select on public.candidate_preferences to authenticated;
create policy "candidate reads own preferences" on public.candidate_preferences
  for select to authenticated using (public.is_candidate_owner(candidate_id));

create function public.save_candidate_preferences(p_direction text,p_technologies text,
  p_arrangement text,p_responsibilities text,p_support text)
returns void language plpgsql security definer set search_path='' as $$
declare owner_id uuid;
begin
  select id into owner_id from public.candidates
    where auth_user_id=auth.uid() and privacy_status='ACTIVE';
  if owner_id is null then raise exception 'Candidate account required' using errcode='42501'; end if;
  if length(coalesce(p_direction,''))>500 or length(coalesce(p_technologies,''))>500
    or length(coalesce(p_arrangement,''))>500 or length(coalesce(p_responsibilities,''))>1000
    or length(coalesce(p_support,''))>500 then
    raise exception 'Preference exceeds length limit' using errcode='22023';
  end if;
  insert into public.candidate_preferences(candidate_id,career_direction,preferred_technologies,
    work_arrangement,preferred_responsibilities,support_preferences)
  values(owner_id,btrim(coalesce(p_direction,'')),btrim(coalesce(p_technologies,'')),
    btrim(coalesce(p_arrangement,'')),btrim(coalesce(p_responsibilities,'')),btrim(coalesce(p_support,'')))
  on conflict(candidate_id) do update set career_direction=excluded.career_direction,
    preferred_technologies=excluded.preferred_technologies,
    work_arrangement=excluded.work_arrangement,
    preferred_responsibilities=excluded.preferred_responsibilities,
    support_preferences=excluded.support_preferences,updated_at=now();
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
  values(auth.uid(),'CANDIDATE','CANDIDATE_PREFERENCES_UPDATED','candidate',owner_id::text,'{}'::jsonb);
end $$;
revoke all on function public.save_candidate_preferences(text,text,text,text,text) from public,anon;
grant execute on function public.save_candidate_preferences(text,text,text,text,text) to authenticated;
