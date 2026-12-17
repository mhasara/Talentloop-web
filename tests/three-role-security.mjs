import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql as $$
    select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  create schema storage;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
  grant usage on schema auth to authenticated,service_role;
  grant execute on function auth.uid() to authenticated,service_role;
`);
for (const file of readdirSync(new URL('../supabase/migrations/', import.meta.url)).filter(name => name.endsWith('.sql')&&!['202610130002_schedule_interview_recovery.sql','202610130008_schedule_voice_dispatch.sql'].includes(name)).sort()) {
  await db.exec(readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
}

const ids = {
  admin: '00000000-0000-4000-8000-000000000001',
  hr1: '00000000-0000-4000-8000-000000000002',
  hr2: '00000000-0000-4000-8000-000000000003',
  candidate1: '00000000-0000-4000-8000-000000000004',
  candidate2: '00000000-0000-4000-8000-000000000005',
};
await db.exec(`insert into auth.users(id) values ${Object.values(ids).map(id => `('${id}')`).join(',')}`);
await db.exec('alter table public.staff_profiles disable trigger staff_change_audit');
await db.exec(`
  insert into public.staff_profiles(user_id,email,full_name,role) values
    ('${ids.admin}','admin@test.invalid','Administrator','SUPER_ADMIN'),
    ('${ids.hr1}','hr1@test.invalid','HR One','HR_MANAGER'),
    ('${ids.hr2}','hr2@test.invalid','HR Two','HR_MANAGER');
  insert into public.candidates(email,full_name,auth_user_id) values
    ('candidate1@test.invalid','Candidate One','${ids.candidate1}'),
    ('candidate2@test.invalid','Candidate Two','${ids.candidate2}');
  insert into public.hiring_requests(title,department,hiring_manager_id,justification,positions,application_deadline,submitted_by)
    values('Engineer','Engineering','${ids.hr1}','A documented need for engineering capacity.',1,current_date+30,'${ids.hr1}');
  insert into public.vacancies(hiring_request_id,reference,title,department,location,employment_type,description,application_deadline,created_by)
    select id,'VAC-TEST1234','Engineer','Engineering','Remote','FULL_TIME',
      'Build and maintain the engineering platform with documented requirements.',current_date+30,'${ids.hr1}'
      from public.hiring_requests limit 1;
  insert into public.applications(candidate_id,vacancy_id,public_reference,consent_version,consented_at)
    select c.id,v.id,'APP-AAAAAAAAAAAAAAAAAAAA','1',now() from public.candidates c cross join public.vacancies v
      where c.auth_user_id='${ids.candidate1}';
  insert into public.job_requirements(vacancy_id,requirement_key,requirement_text)
    select id,'REACT','Build React features' from public.vacancies;
`);
await db.exec('alter table public.staff_profiles enable trigger staff_change_audit');
const scalar = async query => (await db.query(query)).rows[0]?.value;
const as = async (user, fn) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${user}',false);`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
};
const app = (await db.query('select id from public.applications')).rows[0].id;
const requirement = (await db.query('select id from public.job_requirements')).rows[0].id;

await as(ids.candidate1, async () => {
  assert.equal(await scalar('select public.current_actor_role() value'), 'CANDIDATE');
  assert.equal(await scalar('select count(*)::int value from public.candidates'), 1);
  assert.equal(await scalar('select count(*)::int value from public.applications'), 1);
  await db.query('select public.submit_candidate_evidence_v2($1,$2,$3,$4,$5)', [app, requirement, 'I built a React interface for a real project.', null, null]);
  await assert.rejects(db.query('select public.verify_candidate_evidence((select id from public.candidate_evidence limit 1),$1,$2)', ['VERIFIED', 'Independently inspected this work.']));
});
await as(ids.candidate2, async () => {
  assert.equal(await scalar('select count(*)::int value from public.applications'), 0);
  assert.equal(await scalar('select count(*)::int value from public.candidate_evidence'), 0);
  await assert.rejects(db.query('select public.submit_candidate_challenge($1,$2,$3)', [app, requirement, 'I disagree with this interpretation of my work.']));
});
await as(ids.hr1, async () => {
  assert.equal(await scalar('select public.current_actor_role() value'), 'HR');
  assert.equal(await scalar('select count(*)::int value from public.applications'), 1);
  await db.query('select public.request_candidate_evidence($1,$2,$3)', [app, requirement, 'Please provide a project explanation.']);
  await db.query('select public.begin_evidence_ai_run($1,$2,$3,$4)', [app, 'REQUIREMENT_EVALUATION', null, 'openai/gpt-oss-20b']);
  assert.equal(await scalar('select count(*)::int value from public.ai_analysis_runs'), 1);
});
await as(ids.hr2, async () => {
  assert.equal(await scalar('select count(*)::int value from public.applications'), 1);
  assert.equal(await scalar('select count(*)::int value from public.candidates'), 1);
  assert.equal(await scalar("select count(*)::int value from public.candidates where email='candidate1@test.invalid' and full_name='Candidate One'"), 1);
  assert.equal(await scalar('select count(*)::int value from public.candidate_documents'), 0);
  assert.equal(await scalar('select count(*)::int value from public.evidence_requests'), 1);
  await db.query('select public.begin_evidence_ai_run($1,$2,$3,$4)', [app, 'REQUIREMENT_EVALUATION', null, 'openai/gpt-oss-20b']);
  assert.equal(await scalar('select count(*)::int value from public.ai_analysis_runs'), 2);
});
await as(ids.candidate1, async () => {
  assert.equal(await scalar('select count(*)::int value from public.evidence_requests'), 1);
  assert.equal(await scalar('select count(*)::int value from public.ai_analysis_runs'), 0);
  await assert.rejects(db.query('select public.begin_evidence_ai_run($1,$2,$3,$4)', [app, 'REQUIREMENT_EVALUATION', null, 'openai/gpt-oss-20b']));
});
await as(ids.admin, async () => {
  assert.equal(await scalar('select public.current_actor_role() value'), 'ADMIN');
  assert.equal(await scalar('select count(*)::int value from public.applications'), 0);
  assert.equal(await scalar("select count(*)::int value from public.audit_logs where action in ('CANDIDATE_EVIDENCE_SUBMITTED','EVIDENCE_REQUESTED')"), 2);
  assert.equal(await scalar('select count(*)::int value from public.admin_user_directory()'), 5);
  await db.query('select public.admin_set_candidate_access($1,false)',[ids.candidate2]);
  assert.equal(await scalar("select count(*)::int value from public.admin_user_directory() where user_id='"+ids.candidate2+"' and account_status='RESTRICTED'"),1);
});
await as(ids.hr1, async () => {
  await assert.rejects(db.query('select public.admin_user_directory()'));
  const result = await db.query("select public.create_hr_job('Analyst','Operations','Remote','FULL_TIME','Analyze operational evidence and document the current work and constraints.','[\"Analyze data\"]'::jsonb,'[]'::jsonb,current_date+30,true) id");
  assert.equal(result.rows.length, 1);
  assert.equal(await scalar("select count(*)::int value from public.vacancies where title='Analyst' and status='OPEN'"), 1);
  await db.query("select public.update_hr_job($1,'Analyst','Operations','Remote','FULL_TIME','Analyze operational evidence and document the current work and constraints.','[\"Analyze reports\"]'::jsonb,'[]'::jsonb,current_date+30,true)",[result.rows[0].id]);
  assert.equal(await scalar("select count(*)::int value from public.job_requirements where requirement_text='Analyze reports' and is_active"),1);
  const interview=await db.query('select public.schedule_hr_interview($1,now()+interval \'2 days\',45,null) id',[app]);
  assert.equal(interview.rows.length,1);
});
assert.equal(await scalar("select has_function_privilege('authenticated','public.schedule_interview(uuid,uuid,timestamptz,integer,text)','EXECUTE') value"),false);
assert.equal(await scalar("select has_table_privilege('authenticated','storage.objects','SELECT') value"), false);
assert.equal(await scalar("select has_table_privilege('authenticated','storage.objects','INSERT') value"), false);
assert.equal(await scalar("select has_function_privilege('anon','public.lookup_candidate_journey(text,text)','EXECUTE') value"), false);
await db.close();
console.log('Three-role ownership, RLS, audited actions, and private storage passed.');
