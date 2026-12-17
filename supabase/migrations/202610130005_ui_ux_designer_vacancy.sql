-- Published UI/UX Designer vacancy with observable, evidence-based requirements.
do $$
declare
  actor uuid;
  sample_request_id uuid := '10000000-0000-4000-8000-000000000005';
  sample_vacancy_id uuid := '11000000-0000-4000-8000-000000000005';
begin
  select user_id into actor from public.staff_profiles
  where is_active and role='HR_MANAGER' order by created_at limit 1;
  if actor is null then
    raise notice 'UI/UX Designer vacancy skipped: no active HR account.';
    return;
  end if;

  insert into public.hiring_requests(
    id,title,department,hiring_manager_id,justification,positions,
    application_deadline,status,submitted_by,approved_by,decision_rationale,decided_at
  ) values(
    sample_request_id,'UI/UX Designer','Product & Design',actor,
    'Add dedicated UI and UX design capacity for accessible candidate and workforce product experiences.',
    1,current_date+35,'APPROVED',actor,actor,
    'Approved as a practical design vacancy with evidence-based selection requirements.',now()
  ) on conflict(id) do nothing;

  insert into public.vacancies(
    id,hiring_request_id,reference,slug,title,department,location,employment_type,
    description,requirements,required_skills,application_deadline,status,published_at,created_by
  ) values(
    sample_vacancy_id,sample_request_id,'VAC-DEMOUIUX26','ui-ux-designer-demo',
    'UI/UX Designer','Product & Design','Hybrid, Colombo, Sri Lanka','FULL_TIME',
    'Design clear, accessible web experiences for recruitment and workforce products. You will work with users, HR specialists, product stakeholders, and frontend engineers to understand workflow problems, create user journeys and prototypes, test design decisions, and document reusable interface patterns. We welcome evidence from professional, freelance, academic, or substantial personal projects.',
    '["Portfolio with at least two case studies explaining the problem, your contribution, design decisions, and results","Evidence of user research or usability testing used to improve a design","Experience creating user flows, wireframes, and interactive prototypes","Ability to design responsive and accessible web interfaces","Ability to collaborate with engineers and communicate implementation details"]'::jsonb,
    '["Figma or equivalent design software","User research","Interaction design","Wireframing and prototyping","Responsive UI design","Web accessibility","Design systems"]'::jsonb,
    current_date+35,'OPEN',now(),actor
  ) on conflict(id) do update set application_deadline=excluded.application_deadline,status='OPEN',updated_at=now();

  insert into public.job_reality_details(
    vacancy_id,technology_stack,expected_autonomy,collaboration_level,
    support_expectations,first_90_days,six_month_success
  ) values(
    sample_vacancy_id,'Figma, shared design libraries, browser-based prototypes, and collaboration with React frontend teams.',
    'Own defined design problems from discovery through developer handoff, while seeking review for high-impact product changes.',
    'Work closely with HR users, candidates, product owners, and frontend engineers through research and design reviews.',
    'No on-call duties. Regular product critique, accessibility review, and engineering collaboration are expected.',
    'Learn the product domain, complete user research for one workflow, and deliver an accessible tested prototype.',
    'Ship measurable workflow improvements and contribute reusable patterns to the product design system.'
  ) on conflict(vacancy_id) do update set
    technology_stack=excluded.technology_stack,expected_autonomy=excluded.expected_autonomy,
    collaboration_level=excluded.collaboration_level,support_expectations=excluded.support_expectations,
    first_90_days=excluded.first_90_days,six_month_success=excluded.six_month_success,updated_at=now();

  insert into public.job_reality_items(vacancy_id,title,description,expected_work_percentage,importance) values
    (sample_vacancy_id,'User research and problem definition','Plan lightweight research, synthesize findings, and define user problems before selecting a design direction.',20,'HIGH'),
    (sample_vacancy_id,'Workflow and interaction design','Create user journeys, flows, wireframes, and detailed interaction designs for complex product workflows.',30,'CRITICAL'),
    (sample_vacancy_id,'Interface and design system work','Produce responsive accessible interfaces and contribute reusable components and patterns.',25,'HIGH'),
    (sample_vacancy_id,'Prototyping and usability testing','Build prototypes, test them with representative users, and document design changes based on evidence.',15,'HIGH'),
    (sample_vacancy_id,'Engineering collaboration','Explain behavior, edge cases, and accessibility expectations during implementation and review.',10,'MEDIUM')
  on conflict(vacancy_id,title) do update set description=excluded.description,
    expected_work_percentage=excluded.expected_work_percentage,importance=excluded.importance,is_active=true,updated_at=now();

  insert into public.vacancy_hr_managers(vacancy_id,hr_user_id,assigned_by)
  values(sample_vacancy_id,actor,actor) on conflict do nothing;

  insert into public.audit_logs(actor_user_id,actor_type,action,entity_type,entity_id,metadata)
  values(actor,'USER','VACANCY_CREATED','vacancy',sample_vacancy_id::text,
    jsonb_build_object('title','UI/UX Designer','published',true,'source','requested sample vacancy'));
end $$;
