-- Candidate Journey Center: public lookup returns only candidate-safe application data.
create or replace function public.lookup_candidate_journey(
  p_application_reference text,
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
  normalized_email text := lower(trim(coalesce(p_email, '')));
begin
  if length(trim(coalesce(p_application_reference, ''))) not between 8 and 40
    or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  then
    return null;
  end if;

  select jsonb_build_object(
    'application_reference', application.public_reference,
    'candidate_name', candidate.first_name,
    'vacancy_title', vacancy.title,
    'department', vacancy.department,
    'location', vacancy.location,
    'stage', application.stage,
    'stage_label', case application.stage
      when 'APPLIED' then 'Application received'
      when 'SCREENING' then 'Under review'
      when 'SHORTLISTED' then 'Shortlisted'
      when 'INTERVIEW' then 'Interview stage'
      when 'FINAL_REVIEW' then 'Final review'
      when 'OFFER' then 'Offer stage'
      when 'HIRED' then 'Hired'
      when 'REJECTED' then 'Application closed'
      when 'WITHDRAWN' then 'Withdrawn'
      else 'In progress'
    end,
    'applied_at', application.applied_at,
    'updated_at', application.updated_at,
    'next_step', case application.stage
      when 'APPLIED' then 'The recruitment team will review your application.'
      when 'SCREENING' then 'Your application is being reviewed by the recruitment team.'
      when 'SHORTLISTED' then 'The team will contact you if an interview is being arranged.'
      when 'INTERVIEW' then 'Check your email for interview scheduling updates.'
      when 'FINAL_REVIEW' then 'The hiring team is completing its review.'
      when 'OFFER' then 'The recruitment team will contact you with next steps.'
      when 'HIRED' then 'The team will contact you about onboarding.'
      when 'REJECTED' then 'This application is no longer active.'
      when 'WITHDRAWN' then 'This application has been withdrawn.'
      else 'The recruitment team will share the next update.'
    end,
    'timeline', coalesce((
      select jsonb_agg(jsonb_build_object(
        'label', case event.event_type
          when 'APPLICATION_SUBMITTED' then 'Application received'
          when 'INTERVIEW_SCHEDULED' then 'Interview scheduled'
          else 'Application updated'
        end,
        'occurred_at', event.created_at
      ) order by event.created_at)
      from public.application_events event
      where event.application_id = application.id
    ), '[]'::jsonb)
  ) into result
  from public.applications application
  join public.candidates candidate on candidate.id = application.candidate_id
  join public.vacancies vacancy on vacancy.id = application.vacancy_id
  where application.public_reference = upper(trim(p_application_reference))
    and candidate.normalized_email = normalized_email
    and candidate.privacy_status <> 'ANONYMIZED';

  return result;
end
$$;

revoke all on function public.lookup_candidate_journey(text, text) from public, anon, authenticated;
grant execute on function public.lookup_candidate_journey(text, text) to service_role;
