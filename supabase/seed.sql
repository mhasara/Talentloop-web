-- Development/demo records. Run after all migrations with `supabase db reset`,
-- or paste into the SQL editor of a non-production test project.
-- Candidate records are deliberately not Supabase Auth users.

do $$
declare
  actor uuid;
  manager uuid;
  recruiter uuid;
  request_one uuid := '10000000-0000-4000-8000-000000000001';
  request_two uuid := '10000000-0000-4000-8000-000000000002';
  request_three uuid := '10000000-0000-4000-8000-000000000003';
  vacancy_one uuid := '11000000-0000-4000-8000-000000000001';
  vacancy_two uuid := '11000000-0000-4000-8000-000000000002';
  vacancy_three uuid := '11000000-0000-4000-8000-000000000003';
  candidate_one uuid;
  candidate_two uuid;
  candidate_three uuid;
  application_one uuid := '21000000-0000-4000-8000-000000000001';
  application_two uuid := '21000000-0000-4000-8000-000000000002';
  application_three uuid := '21000000-0000-4000-8000-000000000003';
begin
  select user_id into actor from public.staff_profiles
  where is_active and role in ('HR_MANAGER','SUPER_ADMIN')
  order by case role when 'HR_MANAGER' then 0 else 1 end, created_at
  limit 1;

  if actor is null then
    raise notice 'Demo recruitment data skipped: create an active HR manager or super administrator first.';
    return;
  end if;

  select user_id into manager from public.staff_profiles
  where is_active and role = 'HIRING_MANAGER' order by created_at limit 1;
  select user_id into recruiter from public.staff_profiles
  where is_active and role = 'RECRUITER' order by created_at limit 1;
  manager := coalesce(manager, actor);
  recruiter := coalesce(recruiter, actor);

  insert into public.departments(name, slug, created_by) values
    ('Engineering','engineering',actor),
    ('Product & Design','product-design',actor),
    ('People Operations','people-operations',actor)
  on conflict (slug) do update set is_active = true, updated_at = now();

  insert into public.hiring_requests(
    id,title,department,hiring_manager_id,justification,positions,application_deadline,
    status,submitted_by,approved_by,decision_rationale,decided_at
  ) values
    (request_one,'Software Engineering Intern','Engineering',manager,'Add two internship positions to support the approved product delivery and graduate development plan.',2,current_date+45,'APPROVED',actor,actor,'Approved as representative demo recruitment data for system testing.',now()),
    (request_two,'Frontend React Developer','Engineering',manager,'Add a frontend specialist to improve accessibility, application performance and the shared design system.',1,current_date+38,'APPROVED',actor,actor,'Approved as representative demo recruitment data for system testing.',now()),
    (request_three,'Product Designer','Product & Design',manager,'Add product design capacity for user research, interaction design and accessible workflow improvements.',1,current_date+30,'APPROVED',actor,actor,'Approved as representative demo recruitment data for system testing.',now())
  on conflict (id) do update set application_deadline=excluded.application_deadline, updated_at=now();

  insert into public.vacancies(
    id,hiring_request_id,reference,slug,title,department,location,employment_type,
    description,requirements,required_skills,application_deadline,status,recruiter_id,published_at,created_by
  ) values
    (vacancy_one,request_one,'VAC-DEMOSEI2026','software-engineering-intern-demo','Software Engineering Intern','Engineering','Colombo, Sri Lanka','INTERN','Join our engineering team to build and test reliable web application features while learning from experienced developers in a supportive delivery environment.',
      '["Currently studying Software Engineering, Computer Science or a related discipline","Understanding of object-oriented programming and databases","Basic knowledge of REST APIs and Git","Ability to explain technical project decisions"]'::jsonb,
      '["React","Node.js","Java",".NET","PostgreSQL","Git"]'::jsonb,current_date+45,'OPEN',recruiter,now()-interval '3 days',actor),
    (vacancy_two,request_two,'VAC-DEMOFE2026','frontend-react-developer-demo','Frontend React Developer','Engineering','Hybrid · Colombo','FULL_TIME','Build accessible and responsive product experiences in React, collaborate with API engineers and contribute to reusable frontend patterns and quality practices.',
      '["Two or more years of relevant frontend development experience","Strong React and TypeScript fundamentals","Experience integrating REST APIs","Understanding of accessibility and automated testing"]'::jsonb,
      '["React","TypeScript","CSS","REST APIs","Playwright"]'::jsonb,current_date+38,'OPEN',recruiter,now()-interval '2 days',actor),
    (vacancy_three,request_three,'VAC-DEMOPD2026','product-designer-demo','Product Designer','Product & Design','Remote within Sri Lanka','CONTRACT','Research and design clear digital workflows for recruitment and workforce products, working closely with domain experts and software engineers.',
      '["Portfolio demonstrating end-to-end product design work","Experience with user research and interaction design","Ability to document decisions and accessibility considerations"]'::jsonb,
      '["Figma","User research","Prototyping","Accessibility"]'::jsonb,current_date+30,'OPEN',recruiter,now()-interval '1 day',actor)
  on conflict (id) do update set application_deadline=excluded.application_deadline,status='OPEN',updated_at=now();

  insert into public.candidates(
    email,full_name,phone,first_name,last_name,location,education,current_status,
    years_experience,availability,github_url,linkedin_url
  ) values
    ('amal.perera@example.test','Amal Perera','+94 77 100 1001','Amal','Perera','Kandy, Sri Lanka','BSc Software Engineering undergraduate, third year','STUDENT',0.5,'Available for an internship from next month','https://github.com/example-amal','https://linkedin.com/in/example-amal')
  on conflict (normalized_email) do update set updated_at=now()
  returning id into candidate_one;

  insert into public.candidates(
    email,full_name,phone,first_name,last_name,location,education,current_status,
    years_experience,availability,portfolio_url,github_url
  ) values
    ('nethmi.silva@example.test','Nethmi Silva','+94 71 200 2002','Nethmi','Silva','Colombo, Sri Lanka','BSc Computer Science','EMPLOYED',3,'Available after 30 days','https://example.com/nethmi','https://github.com/example-nethmi')
  on conflict (normalized_email) do update set updated_at=now()
  returning id into candidate_two;

  insert into public.candidates(
    email,full_name,phone,first_name,last_name,location,education,current_status,
    years_experience,availability,portfolio_url,linkedin_url
  ) values
    ('dilshan.jay@example.test','Dilshan Jayawardena','+94 76 300 3003','Dilshan','Jayawardena','Galle, Sri Lanka','BA Interaction Design','SELF_EMPLOYED',2.5,'Available immediately','https://example.com/dilshan-design','https://linkedin.com/in/example-dilshan')
  on conflict (normalized_email) do update set updated_at=now()
  returning id into candidate_three;

  insert into public.applications(id,candidate_id,vacancy_id,public_reference,stage,source,consent_version,consented_at,assigned_recruiter_id,applied_at) values
    (application_one,candidate_one,vacancy_one,'APP-DEMO000000000001','SCREENING','CAREER_PORTAL','privacy-v1',now()-interval '2 days',recruiter,now()-interval '2 days'),
    (application_two,candidate_two,vacancy_two,'APP-DEMO000000000002','SHORTLISTED','CAREER_PORTAL','privacy-v1',now()-interval '1 day',recruiter,now()-interval '1 day'),
    (application_three,candidate_three,vacancy_three,'APP-DEMO000000000003','APPLIED','CAREER_PORTAL','privacy-v1',now()-interval '6 hours',recruiter,now()-interval '6 hours')
  on conflict (candidate_id,vacancy_id) do nothing;

  insert into public.application_events(application_id,event_type,payload)
  select seed.application_id, 'DEMO_APPLICATION_CREATED', '{"sample":true}'::jsonb
  from (values(application_one),(application_two),(application_three)) seed(application_id)
  where exists(select 1 from public.applications application where application.id=seed.application_id)
    and not exists(
      select 1 from public.application_events event
      where event.application_id=seed.application_id and event.event_type='DEMO_APPLICATION_CREATED'
    );

  insert into public.audit_logs(actor_user_id,action,entity_type,entity_id,metadata)
  values(actor,'DEMO_RECRUITMENT_DATA_SEEDED','system','public-careers',jsonb_build_object('vacancies',3,'candidates',3));
end
$$;
