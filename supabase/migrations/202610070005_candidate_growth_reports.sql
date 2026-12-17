-- Candidate-facing report snapshots contain only recorded evidence states.
create table public.candidate_growth_reports (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null unique references public.applications(id) on delete cascade,
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  demonstrated jsonb not null default '[]'::jsonb check (jsonb_typeof(demonstrated)='array'),
  less_evidenced jsonb not null default '[]'::jsonb check (jsonb_typeof(less_evidenced)='array'),
  development_suggestions jsonb not null default '[]'::jsonb check (jsonb_typeof(development_suggestions)='array'),
  candidate_visible_feedback text check (candidate_visible_feedback is null or length(candidate_visible_feedback)<=3000),
  feedback_approved_by uuid references public.staff_profiles(user_id),
  feedback_approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((candidate_visible_feedback is null and feedback_approved_by is null and feedback_approved_at is null)
    or (candidate_visible_feedback is not null and feedback_approved_by is not null and feedback_approved_at is not null))
);
create index candidate_growth_reports_candidate on public.candidate_growth_reports(candidate_id,created_at desc);

create table public.candidate_growth_actions (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.candidate_growth_reports(id) on delete cascade,
  candidate_id uuid not null references public.candidates(id) on delete cascade,
  requirement_id uuid not null references public.job_requirements(id),
  title text not null check (length(btrim(title)) between 3 and 300),
  status text not null default 'NOT_STARTED' check (status in ('NOT_STARTED','IN_PROGRESS','EVIDENCE_ADDED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(report_id,requirement_id)
);
create index candidate_growth_actions_candidate on public.candidate_growth_actions(candidate_id,created_at desc);

alter table public.candidate_growth_reports enable row level security;
alter table public.candidate_growth_actions enable row level security;
revoke all on public.candidate_growth_reports,public.candidate_growth_actions from anon,authenticated;
grant select on public.candidate_growth_reports,public.candidate_growth_actions to authenticated;
create policy "candidate reads own growth report" on public.candidate_growth_reports
  for select to authenticated using (public.is_candidate_owner(candidate_id));
create policy "candidate reads own growth actions" on public.candidate_growth_actions
  for select to authenticated using (public.is_candidate_owner(candidate_id));

create function public.create_candidate_growth_report() returns trigger
language plpgsql security definer set search_path='' as $$
declare entry record; shown jsonb:='[]'::jsonb; unclear jsonb:='[]'::jsonb;
  suggestions jsonb:='[]'::jsonb;
begin
  if new.stage<>'REJECTED' or old.stage='REJECTED' then return new; end if;
  for entry in select r.id,r.requirement_text,e.status,e.evidence_strength,e.uncertainty_summary,e.recommended_action
    from public.job_requirements r
    left join lateral (select status,evidence_strength,uncertainty_summary,recommended_action
      from public.requirement_evaluations where application_id=new.id and job_requirement_id=r.id
      order by analysis_version desc limit 1) e on true
    where r.vacancy_id=new.vacancy_id and r.is_active
    order by r.id loop
    if entry.status in ('VERIFIED','SUPPORTED') then
      shown:=shown||jsonb_build_array(jsonb_build_object('requirement_id',entry.id,
        'requirement',entry.requirement_text,'status',entry.status,'evidence_strength',entry.evidence_strength));
    elsif entry.status is not null then
      unclear:=unclear||jsonb_build_array(jsonb_build_object('requirement_id',entry.id,
        'requirement',entry.requirement_text,'status',entry.status,
        'uncertainty',entry.uncertainty_summary));
      if entry.recommended_action not in ('NO_ACTION','REVIEW_WITH_HR') then
        suggestions:=suggestions||jsonb_build_array(jsonb_build_object('requirement_id',entry.id,
          'requirement',entry.requirement_text,'action',entry.recommended_action));
      end if;
    end if;
  end loop;
  insert into public.candidate_growth_reports(application_id,candidate_id,demonstrated,less_evidenced,development_suggestions)
    values(new.id,new.candidate_id,shown,unclear,suggestions) on conflict(application_id) do nothing;
  return new;
end $$;
revoke all on function public.create_candidate_growth_report() from public;
create trigger create_candidate_growth_report_after_rejection
  after update of stage on public.applications for each row execute function public.create_candidate_growth_report();

create function public.publish_candidate_growth_feedback(p_application uuid,p_feedback text)
returns void language plpgsql security definer set search_path='' as $$
declare report_id uuid;
begin
  if not public.can_review_application(p_application) then raise exception 'Application outside HR scope' using errcode='42501'; end if;
  if length(btrim(coalesce(p_feedback,''))) not between 10 and 3000 then raise exception 'Candidate-visible feedback required' using errcode='22023'; end if;
  update public.candidate_growth_reports set candidate_visible_feedback=btrim(p_feedback),
    feedback_approved_by=auth.uid(),feedback_approved_at=now(),updated_at=now()
    where application_id=p_application returning id into report_id;
  if report_id is null then raise exception 'Growth report unavailable' using errcode='22023'; end if;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(auth.uid(),'USER','GROWTH_FEEDBACK_PUBLISHED','candidate_growth_report',report_id::text,
      jsonb_build_object('application_id',p_application));
end $$;
revoke all on function public.publish_candidate_growth_feedback(uuid,text) from public,anon;
grant execute on function public.publish_candidate_growth_feedback(uuid,text) to authenticated;

create function public.save_candidate_growth_action(p_report uuid,p_requirement uuid,p_title text,p_status text)
returns uuid language plpgsql security definer set search_path='' as $$
declare owner_id uuid; result uuid;
begin
  select r.candidate_id into owner_id from public.candidate_growth_reports r
    join public.candidates c on c.id=r.candidate_id
    where r.id=p_report and c.auth_user_id=auth.uid() and c.privacy_status='ACTIVE'
      and exists(select 1 from jsonb_array_elements(r.development_suggestions) s
        where s->>'requirement_id'=p_requirement::text);
  if owner_id is null then raise exception 'Development suggestion unavailable' using errcode='42501'; end if;
  if length(btrim(coalesce(p_title,''))) not between 3 and 300
    or p_status not in ('NOT_STARTED','IN_PROGRESS','EVIDENCE_ADDED') then
    raise exception 'Invalid development action' using errcode='22023';
  end if;
  insert into public.candidate_growth_actions(report_id,candidate_id,requirement_id,title,status)
    values(p_report,owner_id,p_requirement,btrim(p_title),p_status)
    on conflict(report_id,requirement_id) do update set title=excluded.title,status=excluded.status,updated_at=now()
    returning id into result;
  return result;
end $$;
revoke all on function public.save_candidate_growth_action(uuid,uuid,text,text) from public,anon;
grant execute on function public.save_candidate_growth_action(uuid,uuid,text,text) to authenticated;
