-- A sample public internship with observable design requirements.
do $$
declare
  actor uuid;
  sample_request_id uuid := '10000000-0000-4000-8000-000000000004';
  sample_vacancy_id uuid := '11000000-0000-4000-8000-000000000004';
begin
  select user_id into actor from public.staff_profiles
  where is_active and role = 'HR_MANAGER'
  order by created_at limit 1;

  if actor is null then
    raise notice 'Product Design Intern sample skipped: no active HR account.';
    return;
  end if;

  insert into public.hiring_requests (
    id,title,department,hiring_manager_id,justification,positions,
    application_deadline,status,submitted_by,approved_by,decision_rationale,decided_at
  ) values (
    sample_request_id,'Product Design Intern','Product & Design',actor,
    'Support user research, accessible interface design and prototype testing while providing a mentored internship opportunity.',
    1,current_date + 45,'APPROVED',actor,actor,
    'Approved sample internship for demonstrating evidence based design recruitment.',now()
  ) on conflict (id) do nothing;

  insert into public.vacancies (
    id,hiring_request_id,reference,slug,title,department,location,employment_type,
    description,requirements,required_skills,application_deadline,status,published_at,created_by
  ) values (
    sample_vacancy_id,sample_request_id,'VAC-DEMOPDI2026','product-design-intern-demo',
    'Product Design Intern','Product & Design','Hybrid, Colombo, Sri Lanka','INTERN',
    'Join the product team for a mentored internship designing clearer recruitment experiences. Help plan and summarize user interviews, map candidate and HR journeys, sketch accessible screens, build Figma prototypes, and test improvements with feedback. Share your reasoning and iterations with designers and engineers. Students and recent graduates are welcome; class, personal, and volunteer projects count as experience.',
    '["Show one design project or portfolio case study that explains the problem, your contribution, and what changed after feedback","Explain how you would learn from users through interviews, observation, or usability testing","Create wireframes or an interactive prototype for a web or mobile workflow","Explain at least one accessibility consideration in your design work"]'::jsonb,
    '["Figma or an equivalent design tool","Wireframing and prototyping","User research and usability testing","Clear design communication"]'::jsonb,
    current_date + 45,'OPEN',now(),actor
  ) on conflict (id) do nothing;

  insert into public.job_reality_details (
    vacancy_id,technology_stack,expected_autonomy,collaboration_level,
    support_expectations,first_90_days,six_month_success
  ) values (
    sample_vacancy_id,'Figma or equivalent; shared design files and web prototypes',
    'Work with a mentor; own small design tasks and ask for feedback early.',
    'Collaborate with product designers, HR users and frontend engineers.',
    'No on-call duties. Regular design reviews and mentor support are provided.',
    'Understand a candidate or HR workflow, contribute interview notes, and test at least one prototype.',
    'Deliver a documented design improvement with research findings, prototype iterations and accessibility notes.'
  ) on conflict (vacancy_id) do nothing;

  insert into public.job_reality_items (
    vacancy_id,title,description,expected_work_percentage,importance
  ) values
    (sample_vacancy_id,'User research','Help prepare interviews or usability tests and summarize observations.',25,'HIGH'),
    (sample_vacancy_id,'Interface design','Map workflows and create accessible wireframes and interface designs.',35,'HIGH'),
    (sample_vacancy_id,'Prototyping and testing','Build prototypes, gather feedback, and revise design choices.',25,'HIGH'),
    (sample_vacancy_id,'Design communication','Document decisions and present work to the mentor and product team.',15,'MEDIUM')
  on conflict (vacancy_id,title) do nothing;

  insert into public.vacancy_hr_managers (vacancy_id,hr_user_id,assigned_by)
  values (sample_vacancy_id,actor,actor)
  on conflict do nothing;
end $$;
