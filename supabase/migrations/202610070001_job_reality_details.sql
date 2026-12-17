-- Structured job reality supplements the existing vacancy description and arrays.
create table public.job_reality_details (
  vacancy_id uuid primary key references public.vacancies(id) on delete cascade,
  technology_stack text not null default '' check (length(technology_stack) <= 2000),
  expected_autonomy text not null default '' check (length(expected_autonomy) <= 2000),
  collaboration_level text not null default '' check (length(collaboration_level) <= 2000),
  support_expectations text not null default '' check (length(support_expectations) <= 2000),
  first_90_days text not null default '' check (length(first_90_days) <= 4000),
  six_month_success text not null default '' check (length(six_month_success) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.job_reality_items (
  id uuid primary key default gen_random_uuid(),
  vacancy_id uuid not null references public.vacancies(id) on delete cascade,
  title text not null check (length(btrim(title)) between 3 and 160),
  description text not null check (length(btrim(description)) between 10 and 2000),
  expected_work_percentage integer not null check (expected_work_percentage between 1 and 100),
  importance text not null check (importance in ('LOW','MEDIUM','HIGH','CRITICAL')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (vacancy_id,title)
);
create index job_reality_items_active on public.job_reality_items(vacancy_id,id) where is_active;

alter table public.job_reality_details enable row level security;
alter table public.job_reality_items enable row level security;
revoke all on public.job_reality_details, public.job_reality_items from anon,authenticated;
grant select on public.job_reality_details, public.job_reality_items to authenticated;
create policy "managed HR reads job reality details" on public.job_reality_details
  for select to authenticated using (public.can_manage_vacancy(vacancy_id));
create policy "managed HR reads job reality items" on public.job_reality_items
  for select to authenticated using (public.can_manage_vacancy(vacancy_id));

create function public.save_hr_job_reality(p_vacancy uuid,p_details jsonb,p_items jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare item jsonb; item_title text; total_percentage integer;
begin
  if not public.can_manage_vacancy(p_vacancy) then
    raise exception 'Job outside HR scope' using errcode='42501';
  end if;
  if jsonb_typeof(p_details) <> 'object' or jsonb_typeof(p_items) <> 'array'
    or jsonb_array_length(p_items) > 20
    or exists (select 1 from jsonb_array_elements(p_items) as e(value)
      where jsonb_typeof(e.value) <> 'object') then
    raise exception 'Invalid job reality';
  end if;
  if length(coalesce(p_details->>'technology_stack','')) > 2000
    or length(coalesce(p_details->>'expected_autonomy','')) > 2000
    or length(coalesce(p_details->>'collaboration_level','')) > 2000
    or length(coalesce(p_details->>'support_expectations','')) > 2000
    or length(coalesce(p_details->>'first_90_days','')) > 4000
    or length(coalesce(p_details->>'six_month_success','')) > 4000 then
    raise exception 'Job reality field exceeds length limit';
  end if;
  select coalesce(sum((value->>'expected_work_percentage')::integer),0) into total_percentage
    from jsonb_array_elements(p_items) as e(value)
    where (value->>'expected_work_percentage') ~ '^[0-9]{1,3}$';
  if total_percentage > 100 or exists (
    select 1 from jsonb_array_elements(p_items) as e(value)
    where length(btrim(coalesce(value->>'title',''))) not between 3 and 160
      or length(btrim(coalesce(value->>'description',''))) not between 10 and 2000
      or coalesce(value->>'importance','') not in ('LOW','MEDIUM','HIGH','CRITICAL')
      or coalesce(value->>'expected_work_percentage','') !~ '^[0-9]{1,3}$'
      or (value->>'expected_work_percentage')::integer not between 1 and 100
  ) or exists (
    select 1 from jsonb_array_elements(p_items) as e(value)
    group by lower(btrim(value->>'title')) having count(*) > 1
  ) then
    raise exception 'Invalid responsibility or work percentages';
  end if;

  insert into public.job_reality_details(vacancy_id,technology_stack,expected_autonomy,
    collaboration_level,support_expectations,first_90_days,six_month_success)
  values(p_vacancy,btrim(coalesce(p_details->>'technology_stack','')),
    btrim(coalesce(p_details->>'expected_autonomy','')),
    btrim(coalesce(p_details->>'collaboration_level','')),
    btrim(coalesce(p_details->>'support_expectations','')),
    btrim(coalesce(p_details->>'first_90_days','')),
    btrim(coalesce(p_details->>'six_month_success','')))
  on conflict(vacancy_id) do update set technology_stack=excluded.technology_stack,
    expected_autonomy=excluded.expected_autonomy,collaboration_level=excluded.collaboration_level,
    support_expectations=excluded.support_expectations,first_90_days=excluded.first_90_days,
    six_month_success=excluded.six_month_success,updated_at=now();

  update public.job_reality_items set is_active=false,updated_at=now()
    where vacancy_id=p_vacancy and is_active;
  for item in select value from jsonb_array_elements(p_items) as e(value) loop
    item_title:=btrim(item->>'title');
    insert into public.job_reality_items(vacancy_id,title,description,expected_work_percentage,importance)
    values(p_vacancy,item_title,btrim(item->>'description'),
      (item->>'expected_work_percentage')::integer,item->>'importance')
    on conflict(vacancy_id,title) do update set description=excluded.description,
      expected_work_percentage=excluded.expected_work_percentage,
      importance=excluded.importance,is_active=true,updated_at=now();
  end loop;
  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
  values(auth.uid(),'USER','HR_JOB_REALITY_UPDATED','vacancy',p_vacancy::text,
    jsonb_build_object('responsibility_count',jsonb_array_length(p_items)));
end $$;
revoke all on function public.save_hr_job_reality(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.save_hr_job_reality(uuid,jsonb,jsonb) to authenticated;
