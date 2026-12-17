-- HR is the system-wide recruitment owner and can review every candidate
-- application. Interviewer scope and candidate ownership remain unchanged.
create or replace function public.can_manage_vacancy(p_vacancy uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.staff_profiles s cross join public.vacancies v
    where s.user_id=auth.uid() and s.is_active and s.role='HR_MANAGER' and v.id=p_vacancy)
$$;
revoke all on function public.can_manage_vacancy(uuid) from public,anon;
grant execute on function public.can_manage_vacancy(uuid) to authenticated;

-- Candidate profile preferences are part of the HR review record. They do
-- not determine eligibility and remain hidden from other candidates/staff.
create policy "HR reviews candidate preferences" on public.candidate_preferences
  for select to authenticated using (
    exists(select 1 from public.staff_profiles s where s.user_id=auth.uid() and s.is_active and s.role='HR_MANAGER')
    and exists(select 1 from public.applications a where a.candidate_id=candidate_preferences.candidate_id)
  );

create policy "HR reviews candidate growth reports" on public.candidate_growth_reports
  for select to authenticated using (public.can_review_application(application_id));
create policy "HR reviews candidate growth actions" on public.candidate_growth_actions
  for select to authenticated using (public.can_review_application((
    select report.application_id from public.candidate_growth_reports report where report.id=report_id
  )));

notify pgrst,'reload schema';
