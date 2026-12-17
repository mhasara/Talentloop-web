-- Relabel clearly artificial, already closed test vacancies and their requirement titles.
-- Preserve IDs, application evidence, decisions, and immutable AI run history.
do $$
declare item record; job record; replacement text;
begin
  for job in
    select id,title,description,department,location,requirements,required_skills
    from public.vacancies where title='zzzzzzzzzzzzzzzz' and status='CLOSED'
      and description like 'fdsfdsgdfrgdfbdfbfdgdfgdfgdf%'
    for update
  loop
    update public.vacancies set title='Archived test vacancy',department='Test archive',
      location='Archived',description='Historical test record retained for audit. This is not an active job.',
      requirements='["Historical test requirements retained for audit"]'::jsonb,
      required_skills='[]'::jsonb,updated_at=now() where id=job.id;
    insert into public.audit_logs(actor_type,action,entity_type,entity_id,old_value,new_value,metadata)
    values('SYSTEM','PLACEHOLDER_JOB_ARCHIVED','vacancy',job.id::text,
      jsonb_build_object('title',job.title,'description',job.description,'department',job.department,
        'location',job.location,'requirements',job.requirements,'required_skills',job.required_skills),
      jsonb_build_object('title','Archived test vacancy'),
      jsonb_build_object('reason','Clearly artificial closed test job relabelled without deleting history'));
  end loop;
  for item in
    select id,requirement_text from public.job_requirements
    where lower(requirement_text) like 'dfgfhfgjghmbghjm%'
      or lower(requirement_text) like 'fghfghjyjkj%'
    for update
  loop
    replacement:=case when lower(item.requirement_text) like 'dfgfhfgjghmbghjm%'
      then 'Historical test requirement A'
      else 'Historical test requirement B' end;
    update public.job_requirements set requirement_text=replacement,updated_at=now() where id=item.id;
    insert into public.audit_logs(actor_type,action,entity_type,entity_id,old_value,new_value,metadata)
    values('SYSTEM','PLACEHOLDER_REQUIREMENT_REPLACED','job_requirement',item.id::text,
      jsonb_build_object('requirement_text',item.requirement_text),
      jsonb_build_object('requirement_text',replacement),
      jsonb_build_object('reason','Clearly artificial test label replaced without changing evidence history'));
  end loop;
end $$;
