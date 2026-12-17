-- Existing rejected applications predate the Growth Report trigger.
-- Reuse the same snapshot logic without changing application stages or existing reports.
create function public.backfill_candidate_growth_reports() returns integer
language plpgsql security definer set search_path='' as $$
declare application_row record; entry record; shown jsonb; unclear jsonb;
  suggestions jsonb; inserted_count integer:=0;
begin
  for application_row in select a.id,a.candidate_id,a.vacancy_id
    from public.applications a where a.stage='REJECTED'
      and not exists(select 1 from public.candidate_growth_reports g where g.application_id=a.id)
  loop
    shown:='[]'::jsonb; unclear:='[]'::jsonb; suggestions:='[]'::jsonb;
    for entry in select r.id,r.requirement_text,e.status,e.evidence_strength,
        e.uncertainty_summary,e.recommended_action
      from public.job_requirements r
      left join lateral (select status,evidence_strength,uncertainty_summary,recommended_action
        from public.requirement_evaluations where application_id=application_row.id
          and job_requirement_id=r.id order by analysis_version desc limit 1) e on true
      where r.vacancy_id=application_row.vacancy_id
        and (r.is_active or e.status is not null) order by r.id
    loop
      if entry.status in ('VERIFIED','SUPPORTED') then
        shown:=shown||jsonb_build_array(jsonb_build_object('requirement_id',entry.id,
          'requirement',entry.requirement_text,'status',entry.status,
          'evidence_strength',entry.evidence_strength));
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
    insert into public.candidate_growth_reports(application_id,candidate_id,demonstrated,
      less_evidenced,development_suggestions)
      values(application_row.id,application_row.candidate_id,shown,unclear,suggestions)
      on conflict(application_id) do nothing;
    if found then inserted_count:=inserted_count+1; end if;
  end loop;
  return inserted_count;
end $$;
revoke all on function public.backfill_candidate_growth_reports() from public,anon,authenticated;
select public.backfill_candidate_growth_reports();
drop function public.backfill_candidate_growth_reports();
