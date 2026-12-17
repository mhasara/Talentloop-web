import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  create function auth.role() returns text language sql as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role',nullif(current_setting('request.jwt.claim.role',true),'')) $$;
  create schema storage;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
  grant usage on schema auth to authenticated,service_role;
  grant execute on function auth.uid() to authenticated,service_role;
  grant execute on function auth.role() to authenticated,service_role;
`);
for (const file of readdirSync(new URL('../supabase/migrations/', import.meta.url)).filter(name => name.endsWith('.sql')).sort())
  await db.exec(readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
const hr = '00000000-0000-4000-8000-000000000041';
const candidate = '00000000-0000-4000-8000-000000000042';
const other = '00000000-0000-4000-8000-000000000043';
await db.exec(`
  insert into auth.users(id) values ('${hr}'),('${candidate}'),('${other}');
  alter table public.staff_profiles disable trigger staff_change_audit;
  insert into public.staff_profiles(user_id,email,full_name,role) values ('${hr}','checkpoint-hr@test.invalid','Checkpoint HR','HR_MANAGER');
  alter table public.staff_profiles enable trigger staff_change_audit;
  insert into public.hiring_requests(title,department,hiring_manager_id,justification,positions,application_deadline,submitted_by)
    values('Engineer','Engineering','${hr}','Documented engineering requirement.',1,current_date+30,'${hr}');
  insert into public.vacancies(hiring_request_id,reference,title,department,location,employment_type,description,application_deadline,created_by)
    select id,'VAC-CHECKPOINT','Engineer','Engineering','Remote','FULL_TIME','Build and maintain a reliable platform with documented engineering requirements.',current_date+30,'${hr}' from public.hiring_requests;
  insert into public.candidates(email,full_name,auth_user_id) values
    ('checkpoint-a@test.invalid','Candidate A','${candidate}'),('checkpoint-b@test.invalid','Candidate B','${other}');
  insert into public.applications(candidate_id,vacancy_id,public_reference,consent_version,consented_at)
    select c.id,v.id,'APP-CHECKPOINT000000001','1',now() from public.candidates c cross join public.vacancies v where c.auth_user_id='${candidate}';
  insert into public.job_requirements(vacancy_id,requirement_key,requirement_text,priority,category,importance)
    select id,'aws','AWS deployment experience','REQUIRED','TECHNICAL','HIGH' from public.vacancies;
  insert into public.requirement_evaluations(application_id,job_requirement_id,status,reason,evidence_strength,
    uncertainty_summary,recommended_action,human_review_required,analysis_version,source)
    select a.id,r.id,'PARTIAL','AWS is mentioned, deployment responsibility is unclear.','WEAK',
      'Practical deployment responsibility was not identified.','WRITE_EXPLANATION',true,1,'AI'
      from public.applications a cross join public.job_requirements r;
`);
const checkpoint = (await db.query('select id from public.ai_decision_checkpoints')).rows[0].id;
assert.ok(checkpoint);
const decisionInsert = `insert into public.hr_decision_ledger(application_id,decision,decision_by,reason,remaining_uncertainty)
  select id,'SHORTLIST','${hr}','The evidence needs human review before any final hiring action.','AWS deployment still needs clarification.' from public.applications`;
await assert.rejects(db.query(decisionInsert));
const as = async (user, run) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${user}',false);`);
  try { return await run(); } finally { await db.exec('reset role;'); }
};
await as(other, async () => {
  assert.equal((await db.query('select count(*)::int count from public.ai_decision_checkpoints')).rows[0].count,0);
  await assert.rejects(db.query('select public.respond_to_decision_checkpoint($1,$2,$3,$4)',[checkpoint,'CLARIFICATION','I deployed an API on EC2.',null]));
});
await as(candidate, async () => {
  assert.equal((await db.query('select count(*)::int count from public.ai_decision_checkpoints')).rows[0].count,1);
  await db.query('select public.view_decision_checkpoint($1)',[checkpoint]);
  await db.query('select public.respond_to_decision_checkpoint($1,$2,$3,$4)',[checkpoint,'CLARIFICATION','I deployed a Node API on EC2 and configured RDS.',null]);
  await assert.rejects(db.query('select public.respond_to_decision_checkpoint($1,$2,$3,$4)',[checkpoint,'CLARIFICATION','Another response should fail.',null]));
  await assert.rejects(db.query(`update public.requirement_evaluations set status='VERIFIED'`));
});
assert.equal((await db.query('select count(*)::int count from public.checkpoint_responses')).rows[0].count,1);
assert.equal((await db.query('select status from public.ai_decision_checkpoints')).rows[0].status,'UNDER_REVIEW');
await db.query(decisionInsert);
await db.exec(`set role service_role; select set_config('request.jwt.claim.role','service_role',false);`);
await assert.rejects(db.query('select public.finish_decision_checkpoint_analysis($1,$2::jsonb)',[checkpoint,JSON.stringify({status:'VERIFIED',reason:'This should never be accepted',uncertainty:'',supportingEvidenceIds:[],humanReviewRequired:true})]));
assert.equal((await db.query('select count(*)::int count from public.checkpoint_responses')).rows[0].count,1);
await db.query('select public.finish_decision_checkpoint_analysis($1,$2::jsonb)',[checkpoint,JSON.stringify({status:'PARTIAL',reason:'Candidate clarification adds context but independent evidence is still needed.',uncertainty:'Deployment work still needs review.',supportingEvidenceIds:[],humanReviewRequired:true})]);
assert.equal((await db.query('select max(analysis_version)::int version from public.requirement_evaluations')).rows[0].version,2);
assert.equal((await db.query('select status from public.ai_decision_checkpoints')).rows[0].status,'UNDER_REVIEW');
await db.exec('reset role;');
const vacancyId = (await db.query('select id from public.vacancies')).rows[0].id;
const applicationId = (await db.query('select id from public.applications')).rows[0].id;
const second = (await db.query(`insert into public.job_requirements(vacancy_id,requirement_key,requirement_text,priority,category,importance)
  values($1,'design','System architecture experience','REQUIRED','TECHNICAL','CRITICAL') returning id`,[vacancyId])).rows[0].id;
const run = (await db.query(`insert into public.ai_analysis_runs(application_id,service,requested_by,model)
  values($1,'REQUIREMENT_EVALUATION',$2,'openai/gpt-oss-20b') returning id`,[applicationId,hr])).rows[0].id;
const output = {service:'REQUIREMENT_EVALUATION',summary:'Architecture evidence needs clarification.',findings:[{
  requirement_id:second,status:'UNKNOWN',claim:'No architecture project was identified.',evidence:'',source_ids:[],
  uncertainty:'System design responsibility was not identified.',minimum_action:'Ask the candidate for a relevant project.'
}],tasks:[],questions:[],limitations:[],human_review_required:true};
await db.query(`update public.ai_analysis_runs set status='NEEDS_REVIEW',output=$2::jsonb,completed_at=now() where id=$1`,[run,JSON.stringify(output)]);
assert.equal((await db.query(`select count(*)::int count from public.ai_decision_checkpoints where job_requirement_id=$1`,[second])).rows[0].count,1);
const secondCheckpoint = (await db.query('select id from public.ai_decision_checkpoints where job_requirement_id=$1',[second])).rows[0].id;
const ownCandidateId = (await db.query('select id from public.candidates where auth_user_id=$1',[candidate])).rows[0].id;
const otherCandidateId = (await db.query('select id from public.candidates where auth_user_id=$1',[other])).rows[0].id;
const ownLibrary = (await db.query(`insert into public.candidate_evidence_library(candidate_id,title,description,evidence_type)
  values($1,'Architecture project','Designed the API boundary and documented service interactions.','PROJECT') returning id`,[ownCandidateId])).rows[0].id;
const otherLibrary = (await db.query(`insert into public.candidate_evidence_library(candidate_id,title,description,evidence_type)
  values($1,'Other project','This belongs to a different candidate and must stay private.','PROJECT') returning id`,[otherCandidateId])).rows[0].id;
await as(candidate, async () => {
  await assert.rejects(db.query('select public.respond_to_decision_checkpoint($1,$2,$3,$4,$5)',[secondCheckpoint,'EXISTING_EVIDENCE',null,null,otherLibrary]));
  await db.query('select public.respond_to_decision_checkpoint($1,$2,$3,$4,$5)',[secondCheckpoint,'EXISTING_EVIDENCE',null,null,ownLibrary]);
});
assert.equal((await db.query('select count(*)::int count from public.candidate_evidence_library_links where library_id=$1',[ownLibrary])).rows[0].count,1);
await as(other, async () => {
  await assert.rejects(db.query('select public.close_decision_checkpoint_hr($1,$2)',[secondCheckpoint,'Another candidate cannot close this checkpoint.']));
});
await as(hr, async () => {
  await db.query('select public.close_decision_checkpoint_hr($1,$2)',[secondCheckpoint,'Candidate evidence will be reviewed during the structured human interview.']);
});
assert.equal((await db.query('select status from public.ai_decision_checkpoints where id=$1',[secondCheckpoint])).rows[0].status,'RESOLVED');
console.log('PASS: qualifying checkpoint, cross-candidate denial, saved response, rejected VERIFIED output and versioned re-analysis');
