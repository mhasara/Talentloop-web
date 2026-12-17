-- Evidence resolution foundation. These records preserve history; later AI and
-- HR workflows append evaluations rather than overwriting prior conclusions.
create table public.candidate_claims (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  application_id uuid references public.applications(id) on delete cascade,
  capability text not null check(length(trim(capability)) between 2 and 160),
  claim_text text not null check(length(trim(claim_text)) between 3 and 4000),
  source_type text not null check(source_type in ('CV','PROJECT','GITHUB','PORTFOLIO','CERTIFICATE','PROJECT_REPORT','WORK_SAMPLE','WRITTEN_EXPLANATION','ASSESSMENT','INTERVIEW')),
  source_reference text check(source_reference is null or length(trim(source_reference)) between 2 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index candidate_claims_candidate on public.candidate_claims(candidate_id,created_at desc,id);
create index candidate_claims_application on public.candidate_claims(application_id,created_at desc,id) where application_id is not null;

create function public.candidate_claim_scope() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.application_id is not null and not exists(select 1 from public.applications a where a.id=new.application_id and a.candidate_id=new.candidate_id) then
    raise exception 'Claim application does not belong to candidate' using errcode='23503';
  end if;
  return new;
end $$;
revoke all on function public.candidate_claim_scope() from public;
create trigger candidate_claims_scope before insert or update of candidate_id,application_id on public.candidate_claims
for each row execute function public.candidate_claim_scope();

create table public.requirement_evaluations (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  job_requirement_id uuid not null references public.job_requirements(id) on delete cascade,
  status text not null check(status in ('VERIFIED','SUPPORTED','PARTIAL','UNVERIFIED','UNKNOWN','CONTRADICTORY')),
  reason text not null check(length(trim(reason)) between 3 and 4000),
  evidence_strength text not null check(evidence_strength in ('WEAK','MODERATE','STRONG')),
  uncertainty_summary text check(uncertainty_summary is null or length(trim(uncertainty_summary)) between 3 and 2000),
  recommended_action text not null check(recommended_action in ('NO_ACTION','ADD_PROJECT','ADD_GITHUB','UPLOAD_DOCUMENT','WRITE_EXPLANATION','COMPLETE_ASSESSMENT','REVIEW_WITH_HR','RESOLVE_IN_INTERVIEW')),
  human_review_required boolean not null default false,
  analysis_version integer not null check(analysis_version > 0),
  source text not null default 'SYSTEM' check(source in ('SYSTEM','AI','HR')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(application_id,job_requirement_id,analysis_version)
);
create index requirement_evaluations_current on public.requirement_evaluations(application_id,job_requirement_id,analysis_version desc,id);
create index requirement_evaluations_status on public.requirement_evaluations(application_id,status,created_at desc,id);

create table public.requirement_evidence_links (
  id uuid primary key default gen_random_uuid(),
  requirement_evaluation_id uuid not null references public.requirement_evaluations(id) on delete cascade,
  candidate_evidence_id uuid not null references public.candidate_evidence(id) on delete restrict,
  relationship_type text not null check(relationship_type in ('SUPPORTING','CONTRADICTORY','CONTEXT')),
  created_at timestamptz not null default now(),
  unique(requirement_evaluation_id,candidate_evidence_id)
);
create index requirement_evidence_links_evaluation on public.requirement_evidence_links(requirement_evaluation_id,created_at,id);
create index requirement_evidence_links_evidence on public.requirement_evidence_links(candidate_evidence_id,created_at,id);

create function public.requirement_evaluation_scope() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not public.requirement_in_application(new.application_id,new.job_requirement_id) then
    raise exception 'Requirement does not belong to application' using errcode='23503';
  end if;
  return new;
end $$;
revoke all on function public.requirement_evaluation_scope() from public;
create trigger requirement_evaluations_scope before insert or update of application_id,job_requirement_id on public.requirement_evaluations
for each row execute function public.requirement_evaluation_scope();

create function public.requirement_evidence_link_scope() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.requirement_evaluations evaluation join public.candidate_evidence evidence
    on evidence.id=new.candidate_evidence_id where evaluation.id=new.requirement_evaluation_id
      and evidence.application_id=evaluation.application_id and evidence.requirement_id=evaluation.job_requirement_id) then
    raise exception 'Evidence does not belong to evaluated requirement' using errcode='23503';
  end if;
  return new;
end $$;
revoke all on function public.requirement_evidence_link_scope() from public;
create trigger requirement_evidence_links_scope before insert or update of requirement_evaluation_id,candidate_evidence_id on public.requirement_evidence_links
for each row execute function public.requirement_evidence_link_scope();

alter table public.candidate_claims enable row level security;
alter table public.requirement_evaluations enable row level security;
alter table public.requirement_evidence_links enable row level security;
revoke all on public.candidate_claims,public.requirement_evaluations,public.requirement_evidence_links from anon,authenticated;
grant select on public.candidate_claims,public.requirement_evaluations,public.requirement_evidence_links to authenticated;

create policy "candidate or hr reads candidate claims" on public.candidate_claims for select to authenticated
using (public.is_candidate_owner(candidate_id) or (application_id is not null and public.can_review_application(application_id)));
create policy "candidate or hr reads requirement evaluations" on public.requirement_evaluations for select to authenticated
using (public.can_review_application(application_id) or exists(select 1 from public.applications a where a.id=application_id and public.is_candidate_owner(a.candidate_id)));
create policy "candidate or hr reads requirement evidence links" on public.requirement_evidence_links for select to authenticated
using (exists(select 1 from public.requirement_evaluations evaluation where evaluation.id=requirement_evaluation_id
  and (public.can_review_application(evaluation.application_id) or exists(select 1 from public.applications a where a.id=evaluation.application_id and public.is_candidate_owner(a.candidate_id)))));

grant select,insert,update on public.candidate_claims,public.requirement_evaluations,public.requirement_evidence_links to service_role;
