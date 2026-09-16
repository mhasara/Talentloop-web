import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const migration = name => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
const admin = '00000000-0000-4000-8000-000000000001';
const recruiter = '00000000-0000-4000-8000-000000000002';
const interviewer = '00000000-0000-4000-8000-000000000003';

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

await db.exec(migration('202609100001_staff_auth.sql'));
await db.exec(`
  insert into auth.users values('${admin}'),('${recruiter}'),('${interviewer}');
  insert into staff_profiles(user_id,email,full_name,role) values('${admin}','admin@test.invalid','Admin','HR');
`);
await db.exec(migration('202609130001_admin_roles.sql'));
await db.exec(migration('202609130002_admin_access.sql'));
await db.exec(`
  insert into staff_profiles(user_id,email,full_name,role,created_by) values
    ('${recruiter}','recruiter@test.invalid','Recruiter','RECRUITER','${admin}'),
    ('${interviewer}','interviewer@test.invalid','Interviewer','INTERVIEWER','${admin}');
`);
for (const name of [
  '202609140001_admin_configuration.sql',
  '202609140002_admin_workspace.sql',
  '202609150001_hr_capability_ai.sql',
  '202609150002_hr_operations.sql',
  '202609150003_recruitment_core.sql',
]) await db.exec(migration(name));
await db.exec(migration('202609160001_phase1_foundation.sql'));

assert.equal((await db.query('select count(*)::int n from roles')).rows[0].n, 6);
assert.equal((await db.query('select count(*)::int n from user_roles where is_primary')).rows[0].n, 3);

await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${admin}',false);`);
assert.equal((await db.query(`select has_permission('admin.users.manage') allowed`)).rows[0].allowed, true);
assert.equal((await db.query(`select has_permission('applications.transition') allowed`)).rows[0].allowed, false);
assert.equal((await db.query('select count(*)::int n from user_roles')).rows[0].n, 3);
const adminAccess = (await db.query('select current_user_access() value')).rows[0].value;
assert.ok(adminAccess.roles.includes('SUPER_ADMIN'));
assert.ok(adminAccess.permissions.includes('audit.read'));

await db.exec(`select set_config('request.jwt.claim.sub','${recruiter}',false);`);
assert.equal((await db.query(`select has_permission('applications.review.assigned') allowed`)).rows[0].allowed, true);
assert.equal((await db.query(`select has_permission('offers.approve') allowed`)).rows[0].allowed, false);
assert.equal((await db.query('select count(*)::int n from user_roles')).rows[0].n, 1);
await assert.rejects(db.exec(`insert into roles(role_key,name) values('UNSAFE','Unsafe')`));

await db.exec(`select set_config('request.jwt.claim.sub','${interviewer}',false);`);
assert.equal((await db.query(`select has_permission('interviews.score') allowed`)).rows[0].allowed, true);
assert.equal((await db.query(`select has_permission('applications.transition') allowed`)).rows[0].allowed, false);

await db.exec(`reset role; insert into audit_logs(actor_user_id,action,entity_type,entity_id) values('${admin}','FOUNDATION_TEST','system','phase-1')`);
await assert.rejects(db.exec(`update audit_logs set action='TAMPERED' where action='FOUNDATION_TEST'`));
await assert.rejects(db.exec(`delete from audit_logs where action='FOUNDATION_TEST'`));

await db.exec(`select admin_update_staff('${admin}','${interviewer}','deactivate'); set role authenticated; select set_config('request.jwt.claim.sub','${interviewer}',false);`);
assert.equal((await db.query(`select has_permission('interviews.score') allowed`)).rows[0].allowed, false);
assert.equal((await db.query('select current_user_access() value')).rows[0].value, null);
await db.exec('reset role; set role anon');
await assert.rejects(db.query('select * from roles'));
await assert.rejects(db.query(`select has_permission('admin.users.read')`));

await db.exec(`reset role; select admin_update_staff('${admin}','${recruiter}','assign_role','HR_MANAGER')`);
assert.equal((await db.query(`select count(*)::int n from user_roles ur join roles r on r.id=ur.role_id where ur.user_id='${recruiter}' and ur.is_primary and r.role_key='HR_MANAGER'`)).rows[0].n, 1);
assert.equal((await db.query(`select count(*)::int n from user_roles ur join roles r on r.id=ur.role_id where ur.user_id='${recruiter}' and r.role_key='RECRUITER'`)).rows[0].n, 0);
const roleAudit = (await db.query(`select old_value,new_value from audit_logs where action='USER_ROLE_CHANGED' and entity_id='${recruiter}' order by created_at desc limit 1`)).rows[0];
assert.equal(roleAudit.old_value.role, 'RECRUITER');
assert.equal(roleAudit.new_value.role, 'HR_MANAGER');

console.log('PASS: normalized role backfill, least-privilege permissions, RLS visibility, access payload, role synchronization and append-only audit records');
await db.close();
