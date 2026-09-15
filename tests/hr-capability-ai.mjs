import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const sql = name => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
const admin = '00000000-0000-4000-8000-000000000001';
const hr = '00000000-0000-4000-8000-000000000002';
const recruiter = '00000000-0000-4000-8000-000000000003';

await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to authenticated,service_role; grant execute on function auth.uid() to authenticated,service_role;`);
await db.exec(sql('202609100001_staff_auth.sql'));
await db.exec(`insert into auth.users values ('${admin}'),('${hr}'),('${recruiter}'); insert into public.staff_profiles(user_id,email,full_name,role) values ('${admin}','admin@test.invalid','Admin','HR');`);
await db.exec(sql('202609130001_admin_roles.sql'));
await db.exec(sql('202609130002_admin_access.sql'));
await db.exec(`insert into public.staff_profiles(user_id,email,full_name,role,created_by) values ('${hr}','hr@test.invalid','HR User','HR_MANAGER','${admin}'),('${recruiter}','recruiter@test.invalid','Recruiter','RECRUITER','${admin}');`);
await db.exec(sql('202609150001_hr_capability_ai.sql'));

await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${hr}',false);`);
const request = (await db.query(`select create_capability_request('Cloud security capability','Establish cloud security operations before the next product launch.','HIGH',null,'[{"name":"Cloud security","level":4,"importance":"REQUIRED"},{"name":"Incident response","level":3,"importance":"PREFERRED"}]') id`)).rows[0].id;
assert.ok(request);
assert.equal((await db.query(`select count(*)::int n from capability_request_skills where capability_request_id='${request}'`)).rows[0].n, 2);
await assert.rejects(db.exec(`insert into capability_requests(title,business_need,created_by) values ('Bad','This direct write must be blocked by row security.','${hr}')`));
await assert.rejects(db.exec(`select create_capability_request('Bad duplicate','This request contains duplicate capability skill names.','LOW',null,'[{"name":"React","level":3,"importance":"REQUIRED"},{"name":"react","level":4,"importance":"PREFERRED"}]')`));

await db.exec(`reset role; set role service_role;`);
let run;
for (let i = 0; i < 10; i += 1) run = (await db.query(`select begin_capability_ai_run('${hr}','${request}','openai/gpt-oss-20b','test-v1') id`)).rows[0].id;
await assert.rejects(db.exec(`select begin_capability_ai_run('${hr}','${request}','openai/gpt-oss-20b','test-v1')`));
await db.exec(`select finish_capability_ai_run('${hr}','${run}','NEEDS_REVIEW','{"recommended_path":"BUILD","confidence":70,"summary":"Develop internally.","reasons":["Time allows development"],"risks":[],"limitations":["No employee data was evaluated"],"questions_for_hr":[],"human_review_required":true}',null)`);
await assert.rejects(db.exec(`select finish_capability_ai_run('${hr}','${run}','NEEDS_REVIEW','{"recommended_path":"BUILD"}',null)`));
await assert.rejects(db.exec(`select begin_capability_ai_run('${recruiter}','${request}','openai/gpt-oss-20b','test-v1')`));

await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub','${hr}',false);`);
await db.exec(`select record_capability_decision('${request}','${run}','MOVE','HR selected internal mobility after reviewing available evidence.')`);
assert.equal((await db.query(`select status from capability_requests where id='${request}'`)).rows[0].status, 'DECIDED');
await db.exec(`select set_config('request.jwt.claim.sub','${recruiter}',false);`);
await assert.rejects(db.exec(`select create_capability_request('Unauthorized request','Recruiters must not create HR capability decision records.','HIGH',null,'[{"name":"Security","level":4,"importance":"REQUIRED"}]')`));

await db.exec('reset role');
assert.ok((await db.query(`select count(*)::int n from audit_logs where action like 'CAPABILITY_%'`)).rows[0].n >= 13);
console.log('PASS: HR-only creation, skill validation, RLS, Edge Function RPC boundary, rate limit, AI result contract, human decision and audit trail');
await db.close();
