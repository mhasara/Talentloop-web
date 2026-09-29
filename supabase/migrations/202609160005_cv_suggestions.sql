-- Only metadata is retained. CV text and suggested evidence are not stored here.
create table public.cv_suggestion_runs (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  document_id uuid not null references public.candidate_documents(id) on delete cascade,
  requested_by uuid not null references public.staff_profiles(user_id),
  status text not null default 'STARTED' check (status in ('STARTED','COMPLETED','FAILED')),
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index cv_suggestion_runs_rate_limit on public.cv_suggestion_runs(requested_by,created_at desc);
alter table public.cv_suggestion_runs enable row level security;
revoke all on public.cv_suggestion_runs from public,anon,authenticated,service_role;

create function public.begin_cv_suggestion(p_actor uuid,p_application uuid,p_document uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare run_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text, 516));
  perform 1 from public.staff_profiles where user_id=p_actor and is_active and role='HR_MANAGER' for share;
  if not found then raise exception 'Active HR access required' using errcode='42501'; end if;
  if not exists (
    select 1 from public.applications a
    join public.candidates c on c.id=a.candidate_id
    join public.candidate_documents d on d.application_id=a.id and d.candidate_id=c.id
    where a.id=p_application and d.id=p_document and d.kind='CV' and d.mime_type='application/pdf'
      and d.size_bytes between 1 and 10485760 and c.privacy_status='ACTIVE'
      and a.consented_at is not null and a.stage not in ('HIRED','REJECTED','WITHDRAWN')
  ) then raise exception 'Available CV not found' using errcode='P0002'; end if;
  if (select count(*) from public.cv_suggestion_runs where requested_by=p_actor and created_at>now()-interval '1 hour')>=10
    then raise exception 'Suggestion limit reached. Try again in an hour.' using errcode='P0001'; end if;
  insert into public.cv_suggestion_runs(application_id,document_id,requested_by)
    values(p_application,p_document,p_actor) returning id into run_id;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(p_actor,'CV_SUGGESTION_STARTED','application',p_application::text,jsonb_build_object('run_id',run_id));
  return run_id;
end $$;

create function public.finish_cv_suggestion(p_actor uuid,p_run uuid,p_success boolean)
returns void language plpgsql security definer set search_path='' as $$
declare target public.cv_suggestion_runs%rowtype;
begin
  if p_success is null then raise exception 'Outcome required'; end if;
  select * into target from public.cv_suggestion_runs where id=p_run and requested_by=p_actor and status='STARTED' for update;
  if not found then raise exception 'Suggestion run not found' using errcode='P0002'; end if;
  if p_success then
    perform 1 from public.staff_profiles where user_id=p_actor and is_active and role='HR_MANAGER' for share;
    if not found then raise exception 'Active HR access required' using errcode='42501'; end if;
    if not exists(select 1 from public.applications a join public.candidates c on c.id=a.candidate_id
      join public.candidate_documents d on d.application_id=a.id and d.candidate_id=c.id
      where a.id=target.application_id and d.id=target.document_id and c.privacy_status='ACTIVE'
        and a.stage not in ('HIRED','REJECTED','WITHDRAWN') and a.consented_at is not null)
      then raise exception 'Application is no longer available' using errcode='42501'; end if;
  end if;
  update public.cv_suggestion_runs set status=case when p_success then 'COMPLETED' else 'FAILED' end,completed_at=now() where id=p_run;
  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
    values(p_actor,case when p_success then 'CV_SUGGESTION_COMPLETED' else 'CV_SUGGESTION_FAILED' end,
      'application',target.application_id::text,jsonb_build_object('run_id',p_run));
end $$;
revoke all on function public.begin_cv_suggestion(uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.finish_cv_suggestion(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.begin_cv_suggestion(uuid,uuid,uuid) to service_role;
grant execute on function public.finish_cv_suggestion(uuid,uuid,boolean) to service_role;
