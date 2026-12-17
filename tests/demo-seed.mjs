import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.role() returns text language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role',nullif(current_setting('request.jwt.claim.role',true),''))$$;
create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
grant usage on schema auth to authenticated,service_role;grant execute on function auth.uid() to authenticated,service_role;grant execute on function auth.role() to authenticated,service_role;`);
for(const file of readdirSync(new URL('../supabase/migrations/',import.meta.url)).filter(name=>name.endsWith('.sql')).sort())
  await db.exec(readFileSync(new URL(`../supabase/migrations/${file}`,import.meta.url),'utf8'));
const hr='00000000-0000-4000-8000-000000000071';
await db.exec(`insert into auth.users(id) values('${hr}');
alter table public.staff_profiles disable trigger staff_change_audit;
insert into public.staff_profiles(user_id,email,full_name,role)
values('${hr}','demo-hr@test.invalid','Demo HR','HR_MANAGER');
alter table public.staff_profiles enable trigger staff_change_audit;`);
const seed=readFileSync(new URL('../supabase/seed.sql',import.meta.url),'utf8');
await db.exec(seed);
const firstRequirements=(await db.query(`select count(*)::int n from public.job_requirements where vacancy_id in
  (select id from public.vacancies where reference like 'VAC-DEMO%')`)).rows[0].n;
await db.exec(seed);
assert.equal((await db.query(`select count(*)::int n from public.vacancies where reference like 'VAC-DEMO%'`)).rows[0].n,3);
assert.equal((await db.query(`select count(*)::int n from public.job_requirements where vacancy_id in
  (select id from public.vacancies where reference like 'VAC-DEMO%')`)).rows[0].n,firstRequirements);
assert.ok(firstRequirements>=10);
assert.equal((await db.query(`select count(*)::int n from public.requirement_evaluations where reason like 'Sample HR review:%'`)).rows[0].n,10);
const request=(await db.query('select id from public.hiring_requests limit 1')).rows[0].id;
const fakeJob=(await db.query(`insert into public.vacancies(hiring_request_id,reference,title,department,location,
  employment_type,description,application_deadline,status,created_by)
  values($1,'VAC-OLDTEST2026','zzzzzzzzzzzzzzzz','bbbb','dfdsfdsfdsfg','FULL_TIME',
  'fdsfdsgdfrgdfbdfbfdgdfgdfgdf historical fake description',current_date+30,'CLOSED',$2) returning id`,[request,hr])).rows[0].id;
await db.query(`insert into public.job_requirements(vacancy_id,requirement_key,requirement_text)
  values($1,'fake-a','dfgfhfgjghmbghjm,uyjgfjgjgdfghdfgdfrsg'),
    ($1,'fake-b','fghfghjyjkjkghhfhfthftrhyfrty')`,[fakeJob]);
await db.exec(readFileSync(new URL('../supabase/migrations/202610080024_replace_placeholder_requirement_labels.sql',import.meta.url),'utf8'));
assert.equal((await db.query('select title from public.vacancies where id=$1',[fakeJob])).rows[0].title,'Archived test vacancy');
assert.ok((await db.query(`select count(*)::int n from public.job_requirements where vacancy_id=$1
  and requirement_text like 'Historical test requirement%'`,[fakeJob])).rows[0].n>=2);
assert.equal((await db.query(`select count(*)::int n from public.job_requirements where vacancy_id=$1
  and (requirement_text like 'dfgfhfgjghmbghjm%' or requirement_text like 'fghfghjyjkj%')`,[fakeJob])).rows[0].n,0);
console.log('PASS: HR demo seed creates realistic, idempotent jobs, requirements, and evidence states');
await db.close();
