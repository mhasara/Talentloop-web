import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db=new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;create function auth.role() returns text language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role',nullif(current_setting('request.jwt.claim.role',true),''))$$;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);grant usage on schema auth to authenticated,service_role;grant execute on function auth.uid() to authenticated,service_role;grant execute on function auth.role() to authenticated,service_role;`);
const migrations=readdirSync(new URL('../supabase/migrations/',import.meta.url)).filter(name=>name.endsWith('.sql')&&!['202610130002_schedule_interview_recovery.sql','202610130008_schedule_voice_dispatch.sql'].includes(name)).sort();
for(const file of migrations) await db.exec(readFileSync(new URL(`../supabase/migrations/${file}`,import.meta.url),'utf8'));
const tables=await db.query(`select table_name from information_schema.tables where table_schema='public' and table_name in('interview_reports','interview_report_reviews','vacancy_hiring_workflows','offer_reviews')`);
assert.deepEqual(tables.rows.map(row=>row.table_name).sort(),['interview_report_reviews','interview_reports','offer_reviews','vacancy_hiring_workflows']);
for(const name of ['save_interview_report','hr_interview_review_queue','review_interview_report','save_vacancy_hiring_workflow','manage_offer','candidate_offer_overview','respond_to_offer','finalize_hiring']){
 const result=await db.query('select to_regprocedure($1) as function',[`public.${name}`]);
 // Functions are checked by name because PostgreSQL has overloaded typed signatures.
 const found=await db.query(`select count(*)::int as total from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1`,[name]);
 assert.ok(found.rows[0].total>0,`${name} should be installed`);void result;
}
const migration=readFileSync(new URL('../supabase/migrations/202610220002_interview_hiring_workflow.sql',import.meta.url),'utf8');
assert.match(migration,/report_status text not null default 'DRAFT'/);
assert.match(migration,/report_status in\('SUBMITTED','HR_REVIEWED'\) then raise exception 'Submitted reports cannot be edited/);
assert.match(migration,/offer_required boolean not null default true/);
assert.match(migration,/An accepted offer is required/);
assert.match(migration,/Required pre-hire checks are not implemented; hiring cannot be finalized/);
console.log('Interview and hiring workflow migration checks passed.');
await db.close();
