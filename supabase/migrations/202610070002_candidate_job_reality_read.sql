-- Applicants may see the job reality for their own applications.
create policy "candidate reads applied job reality details" on public.job_reality_details
for select to authenticated using (exists (
  select 1 from public.applications a
  where a.vacancy_id=job_reality_details.vacancy_id
    and public.is_candidate_owner(a.candidate_id)
));
create policy "candidate reads applied job responsibilities" on public.job_reality_items
for select to authenticated using (is_active and exists (
  select 1 from public.applications a
  where a.vacancy_id=job_reality_items.vacancy_id
    and public.is_candidate_owner(a.candidate_id)
));
