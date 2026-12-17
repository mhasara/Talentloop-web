create table public.candidate_evidence_library (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  supersedes_id uuid references public.candidate_evidence_library(id),
  title text not null check (length(btrim(title)) between 3 and 160),
  description text not null check (length(btrim(description)) between 10 and 4000),
  evidence_type text not null check (evidence_type in ('PROJECT','GITHUB','PORTFOLIO','CERTIFICATE','DOCUMENT','PROJECT_REPORT','WORK_SAMPLE','WRITTEN_EXPLANATION')),
  related_capabilities text[] not null default '{}',
  evidence_url text check (evidence_url is null or length(evidence_url)<=2048),
  document_id uuid references public.candidate_documents(id),
  verification_state text not null default 'UNVERIFIED' check (verification_state in ('UNVERIFIED','VERIFIED','REJECTED')),
  verified_by uuid references public.staff_profiles(user_id),
  verified_at timestamptz,
  verification_rationale text,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((verification_state='UNVERIFIED' and verified_by is null and verified_at is null)
    or (verification_state<>'UNVERIFIED' and verified_by is not null and verified_at is not null))
);
create index candidate_evidence_library_active on public.candidate_evidence_library(candidate_id,created_at desc) where archived_at is null;

create table public.candidate_evidence_library_links (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references public.candidate_evidence_library(id) on delete restrict,
  application_id uuid not null references public.applications(id) on delete cascade,
  requirement_id uuid not null references public.job_requirements(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(library_id,application_id,requirement_id)
);
create index candidate_evidence_library_links_application on public.candidate_evidence_library_links(application_id,requirement_id);

alter table public.candidate_evidence_library enable row level security;
alter table public.candidate_evidence_library_links enable row level security;
revoke all on public.candidate_evidence_library,public.candidate_evidence_library_links from anon,authenticated;
grant select on public.candidate_evidence_library,public.candidate_evidence_library_links to authenticated;
create policy "candidate or scoped HR reads library evidence" on public.candidate_evidence_library
  for select to authenticated using (public.is_candidate_owner(candidate_id)
    or exists(select 1 from public.candidate_evidence_library_links l
      where l.library_id=id and public.can_review_application(l.application_id)));
create policy "candidate or scoped HR reads library links" on public.candidate_evidence_library_links
  for select to authenticated using (public.can_review_application(application_id)
    or exists(select 1 from public.applications a where a.id=application_id and public.is_candidate_owner(a.candidate_id)));

create function public.save_candidate_library_item(p_id uuid,p_type text,p_title text,p_description text,
  p_capabilities text[],p_url text,p_document uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare owner_id uuid; old_item public.candidate_evidence_library%rowtype; result uuid; replaced uuid;
begin
  select id into owner_id from public.candidates where auth_user_id=auth.uid() and privacy_status='ACTIVE';
  if owner_id is null then raise exception 'Candidate account required' using errcode='42501'; end if;
  if p_type not in ('PROJECT','GITHUB','PORTFOLIO','CERTIFICATE','DOCUMENT','PROJECT_REPORT','WORK_SAMPLE','WRITTEN_EXPLANATION')
    or length(btrim(coalesce(p_title,''))) not between 3 and 160
    or length(btrim(coalesce(p_description,''))) not between 10 and 4000
    or coalesce(array_length(p_capabilities,1),0)>20
    or exists(select 1 from unnest(coalesce(p_capabilities,'{}'::text[])) c where length(btrim(c)) not between 2 and 100)
    or (p_url is not null and (length(p_url)>2048 or p_url !~* '^https://[^[:space:]]+'))
    or (p_document is not null and not exists(select 1 from public.candidate_documents d
      where d.id=p_document and d.candidate_id=owner_id and d.mime_type='application/pdf')) then
    raise exception 'Invalid evidence library item' using errcode='22023';
  end if;
  if p_id is not null then
    select * into old_item from public.candidate_evidence_library where id=p_id and candidate_id=owner_id and archived_at is null for update;
    if not found then raise exception 'Library item unavailable' using errcode='42501'; end if;
    if exists(select 1 from public.candidate_evidence_library_links where library_id=p_id) then
      replaced:=p_id;
      update public.candidate_evidence_library set archived_at=now(),updated_at=now() where id=p_id;
    else
      update public.candidate_evidence_library set title=btrim(p_title),description=btrim(p_description),
        evidence_type=p_type,related_capabilities=coalesce(p_capabilities,'{}'::text[]),evidence_url=p_url,
        document_id=p_document,verification_state='UNVERIFIED',verified_by=null,verified_at=null,
        verification_rationale=null,updated_at=now() where id=p_id returning id into result;
    end if;
  end if;
  if result is null then
    insert into public.candidate_evidence_library(candidate_id,supersedes_id,title,description,evidence_type,
      related_capabilities,evidence_url,document_id)
    values(owner_id,replaced,btrim(p_title),btrim(p_description),p_type,
      coalesce(p_capabilities,'{}'::text[]),p_url,p_document) returning id into result;
  end if;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'CANDIDATE','CANDIDATE_LIBRARY_ITEM_SAVED','candidate_evidence_library',result::text,
      jsonb_build_object('supersedes_id',replaced));
  return result;
end $$;
revoke all on function public.save_candidate_library_item(uuid,text,text,text,text[],text,uuid) from public,anon;
grant execute on function public.save_candidate_library_item(uuid,text,text,text,text[],text,uuid) to authenticated;

create function public.archive_candidate_library_item(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  update public.candidate_evidence_library set archived_at=now(),updated_at=now()
    where id=p_id and archived_at is null and exists(select 1 from public.candidates c
      where c.id=candidate_id and c.auth_user_id=auth.uid() and c.privacy_status='ACTIVE');
  if not found then raise exception 'Library item unavailable' using errcode='42501'; end if;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'CANDIDATE','CANDIDATE_LIBRARY_ITEM_ARCHIVED','candidate_evidence_library',p_id::text,'{}'::jsonb);
end $$;
revoke all on function public.archive_candidate_library_item(uuid) from public,anon;
grant execute on function public.archive_candidate_library_item(uuid) to authenticated;

create function public.link_candidate_library_item(p_library uuid,p_application uuid,p_requirement uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.requirement_in_application(p_application,p_requirement)
    or not exists(select 1 from public.candidate_evidence_library l join public.applications a
      on a.candidate_id=l.candidate_id where l.id=p_library and l.archived_at is null
      and a.id=p_application and a.stage not in ('HIRED','REJECTED','WITHDRAWN')
      and exists(select 1 from public.candidates c where c.id=a.candidate_id
        and c.auth_user_id=auth.uid() and c.privacy_status='ACTIVE')) then
    raise exception 'Evidence or application unavailable' using errcode='42501';
  end if;
  insert into public.candidate_evidence_library_links(library_id,application_id,requirement_id)
    values(p_library,p_application,p_requirement)
    on conflict(library_id,application_id,requirement_id) do update set library_id=excluded.library_id
    returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'CANDIDATE','CANDIDATE_LIBRARY_EVIDENCE_LINKED','candidate_evidence_library_links',result::text,
      jsonb_build_object('application_id',p_application,'requirement_id',p_requirement));
  return result;
end $$;
revoke all on function public.link_candidate_library_item(uuid,uuid,uuid) from public,anon;
grant execute on function public.link_candidate_library_item(uuid,uuid,uuid) to authenticated;
