create table public.hr_interview_plans (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  requested_by uuid not null references public.staff_profiles(user_id),
  focus jsonb not null check(jsonb_typeof(focus)='array' and jsonb_array_length(focus)<=8),
  limitations text not null check(length(btrim(limitations)) between 5 and 1000),
  provider text not null default 'GROQ' check(provider='GROQ'),
  model text not null check(length(model) between 3 and 120),
  created_at timestamptz not null default now()
);
create index hr_interview_plans_application on public.hr_interview_plans(application_id,created_at desc);
alter table public.hr_interview_plans enable row level security;
revoke all on public.hr_interview_plans from anon,authenticated;
grant select on public.hr_interview_plans to authenticated;
create policy "scoped HR reads interview plans" on public.hr_interview_plans
  for select to authenticated using(public.can_review_application(application_id));
grant insert on public.hr_interview_plans to service_role;

create function public.save_hr_interview_plan(p_application uuid,p_actor uuid,p_focus jsonb,
  p_limitations text,p_model text) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if current_setting('request.jwt.claim.role',true) is distinct from 'service_role'
    or not exists(select 1 from public.applications a
      join public.vacancy_hr_managers assignment on assignment.vacancy_id=a.vacancy_id
      join public.staff_profiles staff on staff.user_id=assignment.hr_user_id
      where a.id=p_application and assignment.hr_user_id=p_actor
        and staff.is_active and staff.role='HR_MANAGER')
    or jsonb_typeof(p_focus)<>'array' or jsonb_array_length(p_focus) not between 1 and 8
    or length(btrim(coalesce(p_limitations,''))) not between 5 and 1000
    or length(coalesce(p_model,'')) not between 3 and 120 then
    raise exception 'Trusted, scoped interview plan required' using errcode='42501';
  end if;
  if exists(select 1 from jsonb_array_elements(p_focus) item
    where not exists(select 1 from public.job_requirements r join public.applications a
      on a.vacancy_id=r.vacancy_id where a.id=p_application and r.id=(item->>'requirement_id')::uuid)) then
    raise exception 'Plan requirement outside application' using errcode='42501';
  end if;
  insert into public.hr_interview_plans(application_id,requested_by,focus,limitations,model)
    values(p_application,p_actor,p_focus,btrim(p_limitations),p_model) returning id into result;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
    values(p_actor,'USER','HR_INTERVIEW_PLAN_DRAFT_CREATED','hr_interview_plan',result::text,
      jsonb_build_object('application_id',p_application));
  return result;
end $$;
revoke all on function public.save_hr_interview_plan(uuid,uuid,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.save_hr_interview_plan(uuid,uuid,jsonb,text,text) to service_role;
