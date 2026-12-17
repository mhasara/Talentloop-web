import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const sql = name => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
const admin = '00000000-0000-4000-8000-000000000001';
const hr = '00000000-0000-4000-8000-000000000002';
const manager = '00000000-0000-4000-8000-000000000003';
const recruiter = '00000000-0000-4000-8000-000000000004';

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
  insert into auth.users values('${admin}'),('${hr}'),('${manager}'),('${recruiter}');
  insert into staff_profiles(user_id,email,full_name,role)
  values('${admin}','admin@test.invalid','Admin','HR');
`);
await db.exec(sql('202609130001_admin_roles.sql'));
await db.exec(sql('202609130002_admin_access.sql'));
await db.exec(`
  insert into staff_profiles(user_id,email,full_name,role,created_by) values
    ('${hr}','hr@test.invalid','HR Manager','HR_MANAGER','${admin}'),
    ('${manager}','manager@test.invalid','Hiring Manager','HIRING_MANAGER','${admin}'),
    ('${recruiter}','recruiter@test.invalid','Recruiter','RECRUITER','${admin}');
`);
await db.exec(sql('202609140001_admin_configuration.sql'));
await db.exec(sql('202609150001_hr_capability_ai.sql'));
await db.exec(sql('202609150002_hr_operations.sql'));
await db.exec(sql('202609150003_recruitment_core.sql'));

await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${manager}',false);`);
const requestId = (await db.query(`
  select save_hiring_request(
    null,'Software Engineering Intern','Engineering','${manager}',
    'Two internship positions are needed for the approved engineering delivery plan.',
    2,current_date+30,null,null,true
  ) id
`)).rows[0].id;
await db.exec(`select set_config('request.jwt.claim.sub','${hr}',false);`);
await db.exec(`select decide_hiring_request('${requestId}','APPROVED','HR approved the documented test hiring requirement after review.')`);
const vacancyId = (await db.query(`
  select save_vacancy(
    null,'${requestId}','Software Engineering Intern','Engineering','Colombo','INTERN',
    'Build and test reliable web application features with the engineering delivery team.',
    '["Software Engineering or Computer Science student","REST API fundamentals"]',
    '["React","Git","PostgreSQL"]',current_date+30,'${recruiter}','OPEN'
  ) id
`)).rows[0].id;

await db.exec('reset role');
await db.exec(sql('202609160001_phase1_foundation.sql'));
await db.exec(sql('202609160002_public_careers.sql'));

const slug = (await db.query(`select slug from vacancies where id='${vacancyId}'`)).rows[0].slug;
assert.match(slug, /^software-engineering-intern-/);

await db.exec('set role anon');
const publicRows = (await db.query(`select * from list_public_vacancies(null)`)).rows;
assert.equal(publicRows.length, 1);
assert.equal(publicRows[0].title, 'Software Engineering Intern');
assert.equal(Number(publicRows[0].openings), 2);
assert.equal('created_by' in publicRows[0], false);
await assert.rejects(db.query('select * from vacancies'));
await assert.rejects(db.query(`select submit_candidate_application(
  '${slug}','Public','Candidate','candidate@test.invalid','+94770000000','Colombo',
  'Software Engineering undergraduate','STUDENT',0,'Available immediately',null,
  'https://github.com/example',null,'applications/00000000-0000-4000-8000-000000000099/cv.pdf',
  'cv.pdf','application/pdf',1024
)`));

await db.exec('set role service_role');
const receipt = (await db.query(`select submit_candidate_application(
  '${slug}','Public','Candidate','candidate@test.invalid','+94770000000','Colombo',
  'Software Engineering undergraduate','STUDENT',0,'Available immediately',null,
  'https://github.com/example',null,'applications/00000000-0000-4000-8000-000000000099/cv.pdf',
  'cv.pdf','application/pdf',1024
) value`)).rows[0].value;
assert.match(receipt.application_reference, /^APP-[A-Z0-9]{20}$/);
assert.equal(receipt.vacancy_title, 'Software Engineering Intern');
assert.equal((await db.query(`select count(*) count from candidates where normalized_email='candidate@test.invalid'`)).rows[0].count, 1);
assert.equal((await db.query(`select count(*) count from candidate_documents where application_id in(select id from applications where public_reference='${receipt.application_reference}')`)).rows[0].count, 1);
assert.equal((await db.query(`select count(*) count from application_events where event_type='APPLICATION_SUBMITTED'`)).rows[0].count, 1);
assert.equal((await db.query(`select count(*) count from application_stage_history where to_stage='APPLIED'`)).rows[0].count, 1);
await assert.rejects(db.query(`select submit_candidate_application(
  '${slug}','Public','Candidate','candidate@test.invalid','+94770000000','Colombo',
  'Updated education detail','STUDENT',0,'Available immediately',null,null,null,
  'applications/00000000-0000-4000-8000-000000000098/cv.pdf','cv.pdf','application/pdf',1024
)`));

await db.exec('reset role');
// This regression intentionally replays the pre-simplification schema. Adapt
// only the seed role literals for that historical enum; production seed stays current.
const seedSql = readFileSync(new URL('../supabase/seed.sql', import.meta.url), 'utf8')
  .replaceAll("'HR'", "'HR_MANAGER'").replaceAll("'ADMIN'", "'SUPER_ADMIN'");
await db.exec(seedSql);
await db.exec(seedSql);
assert.equal((await db.query(`select count(*) count from vacancies where status='OPEN'`)).rows[0].count, 4);
assert.equal((await db.query('select count(*) count from candidates')).rows[0].count, 4);
assert.equal((await db.query('select count(*) count from applications')).rows[0].count, 4);
assert.ok((await db.query(`select count(*) count from departments where slug in('engineering','product-design','people-operations')`)).rows[0].count >= 3);

console.log('PASS: public-safe vacancy listing, candidate deduplication, private application intake, document metadata, history and anonymous denial');
await db.close();
