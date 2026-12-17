create table public.hr_interview_evidence (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  requirement_id uuid not null references public.job_requirements(id),
  interview_id uuid references public.interviews(id),
  question text not null check(length(btrim(question)) between 10 and 1000),
  answer_summary text not null check(length(btrim(answer_summary)) between 10 and 4000),
  human_observation text not null check(length(btrim(human_observation)) between 20 and 4000),
  evidence_demonstrated text not null check(length(btrim(evidence_demonstrated)) between 10 and 4000),
  outcome text not null check(outcome in ('SUPPORTED','VERIFIED','STILL_UNCLEAR')),
  recorded_by uuid not null references public.staff_profiles(user_id),
  created_at timestamptz not null default now()
);
create index hr_interview_evidence_application on public.hr_interview_evidence(application_id,created_at desc);
alter table public.hr_interview_evidence enable row level security;
revoke all on public.hr_interview_evidence from anon,authenticated;
grant select on public.hr_interview_evidence to authenticated;
create policy "scoped HR reads interview evidence" on public.hr_interview_evidence
  for select to authenticated using(public.can_review_application(application_id));

create function public.record_hr_interview_evidence(p_application uuid,p_requirement uuid,
  p_interview uuid,p_question text,p_answer text,p_observation text,p_evidence text,p_outcome text)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not public.can_review_application(p_application) or
    not public.requirement_in_application(p_application,p_requirement)
    or (p_interview is not null and not exists(select 1 from public.interviews i
      where i.id=p_interview and i.application_id=p_application)) then
    raise exception 'Interview evidence outside HR scope' using errcode='42501';
  end if;
  if p_outcome not in ('SUPPORTED','VERIFIED','STILL_UNCLEAR')
    or length(btrim(coalesce(p_question,''))) not between 10 and 1000
    or length(btrim(coalesce(p_answer,''))) not between 10 and 4000
    or length(btrim(coalesce(p_observation,''))) not between 20 and 4000
    or length(btrim(coalesce(p_evidence,''))) not between 10 and 4000 then
    raise exception 'Complete human observation required' using errcode='22023';
  end if;
  insert into public.hr_interview_evidence(application_id,requirement_id,interview_id,question,
    answer_summary,human_observation,evidence_demonstrated,outcome,recorded_by)
    values(p_application,p_requirement,p_interview,btrim(p_question),btrim(p_answer),
      btrim(p_observation),btrim(p_evidence),p_outcome,auth.uid()) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','HR_INTERVIEW_EVIDENCE_RECORDED','hr_interview_evidence',result::text,
      jsonb_build_object('application_id',p_application,'requirement_id',p_requirement,'outcome',p_outcome));
  return result;
end $$;
revoke all on function public.record_hr_interview_evidence(uuid,uuid,uuid,text,text,text,text,text) from public,anon;
grant execute on function public.record_hr_interview_evidence(uuid,uuid,uuid,text,text,text,text,text) to authenticated;
