import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const sql = name => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
const admin = '00000000-0000-4000-8000-000000000001';
const hr = '00000000-0000-4000-8000-000000000002';
const manager = '00000000-0000-4000-8000-000000000003';
const recruiter = '00000000-0000-4000-8000-000000000004';
const interviewer = '00000000-0000-4000-8000-000000000005';

await db.exec(`
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql as $$
    select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
  $$;
  create schema storage;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  grant usage on schema auth to authenticated,service_role;
  grant execute on function auth.uid() to authenticated,service_role;
`);
await db.exec(sql('202609100001_staff_auth.sql'));
await db.exec(`
  insert into auth.users values('${admin}'),('${hr}'),('${manager}'),('${recruiter}'),('${interviewer}');
  insert into staff_profiles(user_id,email,full_name,role) values('${admin}','admin@test.invalid','Admin','HR');
`);
await db.exec(sql('202609130001_admin_roles.sql'));
await db.exec(sql('202609130002_admin_access.sql'));
await db.exec(`
  insert into staff_profiles(user_id,email,full_name,role,created_by) values
    ('${hr}','hr@test.invalid','HR Manager','HR_MANAGER','${admin}'),
    ('${manager}','manager@test.invalid','Hiring Manager','HIRING_MANAGER','${admin}'),
    ('${recruiter}','recruiter@test.invalid','Recruiter','RECRUITER','${admin}'),
    ('${interviewer}','interviewer@test.invalid','Interviewer','INTERVIEWER','${admin}');
`);
await db.exec(sql('202609140001_admin_configuration.sql'));
await db.exec(sql('202609150001_hr_capability_ai.sql'));
await db.exec(sql('202609150002_hr_operations.sql'));
await db.exec(sql('202609150003_recruitment_core.sql'));
await db.exec(sql('202609160003_recruitment_assignees.sql'));
await db.exec(sql('202609160004_role_workspaces.sql'));

await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','',false);`);
await assert.rejects(db.query(`select * from list_recruitment_assignees('INTERVIEWER')`));
await db.exec(`select set_config('request.jwt.claim.sub','${hr}',false);`);
assert.equal((await db.query(`select count(*)::int count from list_recruitment_assignees('HIRING_MANAGER')`)).rows[0].count, 1);
assert.equal((await db.query(`select count(*)::int count from list_recruitment_assignees('RECRUITER')`)).rows[0].count, 1);
await db.exec(`select set_config('request.jwt.claim.sub','${recruiter}',false);`);
assert.equal((await db.query(`select count(*)::int count from list_recruitment_assignees('INTERVIEWER')`)).rows[0].count, 1);
await assert.rejects(db.query(`select * from list_recruitment_assignees('HIRING_MANAGER')`));

await db.exec(`select set_config('request.jwt.claim.sub','${manager}',false);`);
const request = (await db.query(`select save_hiring_request(
  null,'Platform Engineer','Technology','${manager}',
  'Additional engineering capacity is required for the approved delivery roadmap.',
  1,current_date+30,null,null,true
) id`)).rows[0].id;
await db.exec(`select set_config('request.jwt.claim.sub','${hr}',false);`);
await db.exec(`select decide_hiring_request('${request}','APPROVED','The documented business need and headcount plan have been reviewed.')`);
const vacancy = (await db.query(`select save_vacancy(
  null,'${request}','Platform Engineer','Technology','Colombo','FULL_TIME',
  'Build and operate reliable platform services with the engineering team.',
  '["Three years relevant experience"]','["Cloud","PostgreSQL"]',
  current_date+30,'${recruiter}','OPEN'
) id`)).rows[0].id;
assert.ok(vacancy);
await assert.rejects(db.exec(`insert into candidates(email,full_name) values('direct@test.invalid','Direct Write')`));

await db.exec(`reset role; insert into candidates(email,full_name) values('candidate@test.invalid','Candidate One')`);
const candidate = (await db.query(`select id from candidates`)).rows[0].id;
await db.exec(`insert into applications(candidate_id,vacancy_id,public_reference,consent_version,consented_at,assigned_recruiter_id)
  values('${candidate}','${vacancy}','APP-1234567890ABCDEF','privacy-v1',now(),'${recruiter}')`);
const application = (await db.query(`select id from applications`)).rows[0].id;

await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${recruiter}',false);`);
await db.exec(`select move_application('${application}','SHORTLISTED','Candidate evidence meets the documented initial screening criteria.')`);
const interview = (await db.query(`select schedule_interview('${application}','${interviewer}',now()+interval '1 day',45,'https://meet.example.test/interview') id`)).rows[0].id;
assert.equal((await db.query(`select stage from applications where id='${application}'`)).rows[0].stage, 'INTERVIEW');

await db.exec(`select set_config('request.jwt.claim.sub','${manager}',false);`);
assert.equal((await db.query(`select count(*)::int count from applications where id='${application}'`)).rows[0].count, 1);
await db.exec(`select submit_hiring_manager_review('${application}','ADVANCE','The candidate demonstrated relevant platform delivery evidence and should advance.')`);
await assert.rejects(db.query(`select schedule_interview('${application}','${interviewer}',now()+interval '2 days',45,null)`));

await db.exec(`select set_config('request.jwt.claim.sub','${interviewer}',false);`);
assert.equal((await db.query(`select count(*)::int count from interviews where id='${interview}'`)).rows[0].count, 1);
assert.equal((await db.query(`select count(*)::int count from candidates where id='${candidate}'`)).rows[0].count, 1);
await db.exec(`select submit_interview_scorecard(
  '${interview}',4,'YES','Strong systems reasoning and clear examples.',
  'Limited direct experience with the deployment platform.',
  'The candidate explained tradeoffs with specific evidence and asked relevant questions.'
)`);
assert.equal((await db.query(`select status from interviews where id='${interview}'`)).rows[0].status, 'COMPLETED');

await db.exec(`select set_config('request.jwt.claim.sub','${recruiter}',false);`);
await db.exec(`select move_application('${application}','FINAL_REVIEW','Interview evidence and the hiring manager review support final consideration.')`);
await assert.rejects(db.exec(`select move_application('${application}','HIRED','Recruiter cannot make the final hiring decision.')`));
await db.exec(`select set_config('request.jwt.claim.sub','${hr}',false);`);
await db.exec(`select move_application('${application}','HIRED','HR confirmed the documented decision after completing human review.')`);
assert.equal((await db.query(`select stage from applications where id='${application}'`)).rows[0].stage, 'HIRED');

console.log('PASS: secure role directories, recruiter scheduling, interviewer scorecards, manager reviews, stage controls and HR-only hiring');
await db.close();
