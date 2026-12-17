-- Candidate-controlled CV interpretation. Original AI output is immutable.
create table public.cv_parse_drafts (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null references auth.users(id) on delete cascade,
  vacancy_id uuid not null references public.vacancies(id),
  cv_sha256 text not null check(cv_sha256 ~ '^[a-f0-9]{64}$'),
  original_extraction jsonb not null check(jsonb_typeof(original_extraction)='object'),
  suggested_questions jsonb not null default '[]'::jsonb check(jsonb_typeof(suggested_questions)='array'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  unique(id,auth_user_id)
);
create index cv_parse_drafts_owner_recent on public.cv_parse_drafts(auth_user_id,created_at desc);

create table public.application_cv_interpretations (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null unique references public.applications(id) on delete cascade,
  draft_id uuid not null unique references public.cv_parse_drafts(id) on delete restrict,
  original_extraction jsonb not null check(jsonb_typeof(original_extraction)='object'),
  candidate_corrections jsonb not null check(jsonb_typeof(candidate_corrections)='object'),
  followup_answers jsonb not null default '[]'::jsonb check(jsonb_typeof(followup_answers)='array'),
  confirmed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index application_cv_interpretations_draft on public.application_cv_interpretations(draft_id);

alter table public.cv_parse_drafts enable row level security;
alter table public.application_cv_interpretations enable row level security;
revoke all on public.cv_parse_drafts,public.application_cv_interpretations from anon,authenticated;
grant select on public.cv_parse_drafts,public.application_cv_interpretations to authenticated;
grant select,insert on public.cv_parse_drafts,public.application_cv_interpretations to service_role;
create policy "candidate reads own CV parse draft" on public.cv_parse_drafts for select to authenticated
  using(auth_user_id=auth.uid() and expires_at>now());
create policy "candidate or HR reads confirmed CV interpretation" on public.application_cv_interpretations for select to authenticated
  using(exists(select 1 from public.applications a where a.id=application_id
    and (public.is_candidate_owner(a.candidate_id) or public.can_review_application(a.id))));

create function public.create_cv_parse_draft(p_user uuid,p_vacancy uuid,p_hash text,p_original jsonb,p_questions jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
  delete from public.cv_parse_drafts old where old.expires_at<now()
    and not exists(select 1 from public.application_cv_interpretations saved where saved.draft_id=old.id);
  if (select count(*) from public.cv_parse_drafts where auth_user_id=p_user and created_at>now()-interval '1 hour')>=10 then
    raise exception 'CV preview limit reached' using errcode='22023';
  end if;
  if jsonb_typeof(p_original)<>'object' or length(p_original::text)>30000
    or jsonb_typeof(p_questions)<>'array' or jsonb_array_length(p_questions)>4 then
    raise exception 'Invalid CV interpretation';
  end if;
  insert into public.cv_parse_drafts(auth_user_id,vacancy_id,cv_sha256,original_extraction,suggested_questions)
    values(p_user,p_vacancy,p_hash,p_original,p_questions) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(p_user,'CANDIDATE','CV_PARSE_PREVIEW_CREATED','cv_parse_draft',result::text,jsonb_build_object('vacancy_id',p_vacancy));
  return result;
end $$;
revoke all on function public.create_cv_parse_draft(uuid,uuid,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.create_cv_parse_draft(uuid,uuid,text,jsonb,jsonb) to service_role;

-- Keep application creation and interpretation persistence in one transaction.
create function public.submit_candidate_application_with_preview(p_payload jsonb,p_draft uuid,p_user uuid,p_cv_hash text,p_corrections jsonb,p_answers jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare draft public.cv_parse_drafts%rowtype; receipt jsonb; application_uuid uuid;
begin
  select * into draft from public.cv_parse_drafts where id=p_draft and auth_user_id=p_user and expires_at>now() for update;
  if not found or draft.cv_sha256<>p_cv_hash or not exists(select 1 from public.vacancies v
    where v.id=draft.vacancy_id and v.slug=p_payload->>'vacancySlug') then
    raise exception 'CV preview is expired or does not match this application' using errcode='22023';
  end if;
  if jsonb_typeof(p_corrections)<>'object' or length(p_corrections::text)>30000
    or jsonb_typeof(p_answers)<>'array' or length(p_answers::text)>12000
    or jsonb_array_length(p_answers)>4 then raise exception 'Invalid CV corrections or answers'; end if;
  if exists(select 1 from jsonb_array_elements(p_answers) a where jsonb_typeof(a)<>'object'
    or length(coalesce(a->>'answer',''))>1200
    or not exists(select 1 from jsonb_array_elements(draft.suggested_questions) q
      where q->>'requirementId'=a->>'requirementId')) then raise exception 'Answer does not match a suggested question'; end if;
  receipt := public.submit_candidate_application(
    p_payload->>'vacancySlug',p_payload->>'firstName',p_payload->>'lastName',p_payload->>'email',
    p_payload->>'phone',p_payload->>'location',p_payload->>'education',p_payload->>'currentStatus',
    (p_payload->>'yearsExperience')::numeric,p_payload->>'availability',p_payload->>'portfolioUrl',
    p_payload->>'githubUrl',p_payload->>'linkedinUrl',p_payload->>'storagePath',
    p_payload->>'originalName',p_payload->>'mimeType',(p_payload->>'sizeBytes')::bigint
  );
  select id into application_uuid from public.applications where public_reference=receipt->>'application_reference';
  insert into public.application_cv_interpretations(application_id,draft_id,original_extraction,candidate_corrections,followup_answers)
    values(application_uuid,draft.id,draft.original_extraction,p_corrections,p_answers);
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(p_user,'CANDIDATE','CV_INTERPRETATION_CONFIRMED','application',application_uuid::text,
      jsonb_build_object('draft_id',draft.id,'followup_answers',jsonb_array_length(p_answers)));
  return receipt;
end $$;
revoke all on function public.submit_candidate_application_with_preview(jsonb,uuid,uuid,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.submit_candidate_application_with_preview(jsonb,uuid,uuid,text,jsonb,jsonb) to service_role;
