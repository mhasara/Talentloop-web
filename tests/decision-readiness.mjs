import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create function auth.role() returns text language sql as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role',nullif(current_setting('request.jwt.claim.role',true),''))$$;
  create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
  grant usage on schema auth to authenticated,service_role;
  grant execute on function auth.uid() to authenticated,service_role;
  grant execute on function auth.role() to authenticated,service_role;
`);
for (const file of readdirSync(new URL('../supabase/migrations/', import.meta.url)).filter(name=>name.endsWith('.sql')).sort())
  await db.exec(readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url),'utf8'));

const hr='00000000-0000-4000-8000-000000000061';
const candidate='00000000-0000-4000-8000-000000000062';
const other='00000000-0000-4000-8000-000000000063';
await db.exec(`
  insert into auth.users(id) values ('${hr}'),('${candidate}'),('${other}');
  alter table public.staff_profiles disable trigger staff_change_audit;
  insert into public.staff_profiles(user_id,email,full_name,role)
    values('${hr}','readiness-hr@test.invalid','Readiness HR','HR_MANAGER');
  alter table public.staff_profiles enable trigger staff_change_audit;
  insert into public.hiring_requests(title,department,hiring_manager_id,justification,positions,application_deadline,submitted_by)
    values('Engineer','Engineering','${hr}','A documented platform engineering capacity need.',1,current_date+30,'${hr}');
  insert into public.vacancies(hiring_request_id,reference,title,department,location,employment_type,description,application_deadline,created_by)
    select id,'VAC-READINESS','Engineer','Engineering','Remote','FULL_TIME',
      'Build a reliable platform with tested, documented architecture.',current_date+30,'${hr}' from public.hiring_requests;
  insert into public.candidates(email,full_name,auth_user_id)
    values('readiness-candidate@test.invalid','Readiness Candidate','${candidate}');
  insert into public.applications(candidate_id,vacancy_id,public_reference,consent_version,consented_at,stage)
    select c.id,v.id,'APP-READINESS000000001','1',now(),'FINAL_REVIEW'
    from public.candidates c cross join public.vacancies v;
  insert into public.admin_configuration(kind,name,description,settings,created_by)
    values('system','System settings','Readiness test policy',
      '{"organization_name":"Example","timezone":"UTC","support_email":"hr@test.invalid","date_format":"en-GB","decision_readiness_override_allowed":false}'::jsonb,'${hr}');
`);
const app=(await db.query('select id from public.applications')).rows[0].id;
const vacancy=(await db.query('select id from public.vacancies')).rows[0].id;
const requirementIds={};
for (const [key,status,importance,source] of [
  ['React','VERIFIED','CRITICAL','HR'],['Node','VERIFIED','HIGH','HR'],
  ['AWS','SUPPORTED','HIGH','HR'],['Architecture','UNKNOWN','HIGH','AI'],
  ['Leadership','SUPPORTED','MEDIUM','HR'],
]) {
  const id=(await db.query(`insert into public.job_requirements(vacancy_id,requirement_key,requirement_text,priority,category,importance)
    values($1,$2,$3,'REQUIRED','TECHNICAL',$4) returning id`,[vacancy,key.toLowerCase(),`${key} capability`,importance])).rows[0].id;
  requirementIds[key]=id;
  await db.query(`insert into public.requirement_evaluations(application_id,job_requirement_id,status,reason,evidence_strength,
    uncertainty_summary,recommended_action,human_review_required,analysis_version,source)
    values($1,$2,$3,$4,$5,$6,'REVIEW_WITH_HR',false,1,$7)`,
    [app,id,status,`${key} evidence was reviewed for this requirement.`,status==='UNKNOWN'?'WEAK':'STRONG',
      status==='UNKNOWN'?'System architecture remains unclear.':'No material uncertainty remains.',source]);
}
await db.query(`insert into public.assessments(application_id,requirement_id,instructions,status,assigned_by)
  values($1,$2,'Explain the architecture and its important tradeoffs.','REVIEWED',$3)`,[app,requirementIds.Architecture,hr]);
const interview=(await db.query(`insert into public.interviews(application_id,interviewer_id,scheduled_by,scheduled_at)
  values($1,$2,$2,now()+interval '1 day') returning id`,[app,hr])).rows[0].id;
const as=async(user,run)=>{
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${user}',false);`);
  try{return await run();}finally{await db.exec('reset role;');}
};
const check=async()=> (await db.query('select * from public.check_human_decision_readiness($1)',[app])).rows[0];
const offer=()=>db.query('select public.record_hr_decision($1,$2,$3,$4,$5,$6)',
  [app,'OFFER','HR reviewed the job requirements and human interview evidence.','{}','No unresolved material uncertainty.',null]);

await as(candidate,async()=>{
  assert.equal((await db.query('select count(*)::int n from public.decision_readiness_checks')).rows[0].n,0);
  await assert.rejects(check());
  await assert.rejects(db.query(`insert into public.decision_readiness_checks(application_id,status,critical_requirements_reviewed,
    high_requirements_reviewed,open_challenges_count,open_checkpoint_count,pending_evidence_count,
    pending_assessment_review_count,unreviewed_contradiction_count,required_interview_complete,
    mandatory_eligibility_confirmed,issues_json,created_by)
    values($1,'READY',true,true,0,0,0,0,0,true,true,'[]'::jsonb,$2)`,[app,candidate]));
  await assert.rejects(offer());
  await assert.rejects(db.query('select public.record_hr_decision_unchecked($1,$2,$3,$4,$5,$6)',
    [app,'OFFER','Candidate cannot invoke private ledger writer.','{}','No uncertainty.',null]));
});
await as(other,async()=>{await assert.rejects(check());});
await as(hr,async()=>{
  const result=await check();
  assert.equal(result.status,'NEEDS_REVIEW');
  assert.deepEqual(result.issues_json.map(item=>item.code),['INTERVIEW_REQUIRED']);
  await assert.rejects(offer());
  assert.equal((await db.query('select count(*)::int n from public.hr_decision_ledger')).rows[0].n,0);
});
await db.query(`update public.interviews set status='COMPLETED' where id=$1`,[interview]);
await as(hr,async()=>{
  await db.query('select public.record_hr_interview_evidence($1,$2,$3,$4,$5,$6,$7,$8)',
    [app,requirementIds.Architecture,interview,'How did you design the system boundary?',
      'The candidate described a clear service boundary and tradeoffs.',
      'The candidate explained the architecture using concrete production examples.',
      'Design rationale and deployment tradeoffs.','SUPPORTED']);
  assert.equal((await check()).status,'READY');
});
// A new challenge or unverified submission invalidates the earlier READY result.
const challenge=(await db.query(`insert into public.candidate_challenges(application_id,requirement_id,statement,submitted_by)
  values($1,$2,'I disagree with the interpretation of my architecture experience.',$3) returning id`,
  [app,requirementIds.Leadership,candidate])).rows[0].id;
await as(hr,async()=>{
  assert.ok((await check()).issues_json.some(item=>item.code==='OPEN_CHALLENGE'));
  await assert.rejects(offer());
});
await db.query('delete from public.candidate_challenges where id=$1',[challenge]);
const pending=(await db.query(`insert into public.candidate_evidence(application_id,requirement_id,evidence_text,submitted_by)
  values($1,$2,'A recent architecture work sample for HR to verify.',$3) returning id`,
  [app,requirementIds.Architecture,candidate])).rows[0].id;
await as(hr,async()=>{
  assert.ok((await check()).issues_json.some(item=>item.code==='PENDING_EVIDENCE'));
  await assert.rejects(offer());
});
// A malformed AI draft is never a readiness input.
await assert.rejects(db.query(`insert into public.ai_analysis_runs(application_id,service,requested_by,model,status,output)
  values($1,'REQUIREMENT_EVALUATION',$2,'test-model','NEEDS_REVIEW','{"status":"READY"}'::jsonb)`,[app,hr]));
await as(hr,async()=>{assert.equal((await check()).status,'NEEDS_REVIEW');});
await db.exec(`begin; update public.admin_configuration
  set settings=jsonb_set(settings,'{decision_readiness_override_allowed}','true'::jsonb)
  where kind='system';`);
await as(hr,async()=>{
  await db.exec('savepoint invalid_override;');
  await assert.rejects(db.query('select public.record_hr_decision_with_readiness($1,$2,$3,$4,$5,$6,$7,$8)',
    [app,'OFFER','HR reviewed the available evidence and recorded remaining gaps.','{}',
      'One submitted item still needs source review.',null,'Too short',null]));
  await db.exec('rollback to savepoint invalid_override;');
  await db.query('select public.record_hr_decision_with_readiness($1,$2,$3,$4,$5,$6,$7,$8)',
    [app,'OFFER','HR reviewed the available evidence and recorded remaining gaps.','{}',
      'One submitted item still needs source review.',null,
      'The candidate work sample is still being verified, and HR accepts responsibility for proceeding.',null]);
  assert.equal((await db.query('select count(*)::int n from public.decision_readiness_overrides')).rows[0].n,1);
});
await db.exec('rollback;');
await db.query('delete from public.candidate_evidence where id=$1',[pending]);
const mandatory=(await db.query(`insert into public.job_requirements(vacancy_id,requirement_key,requirement_text,priority,category,importance)
  values($1,'license','Mandatory professional licence','REQUIRED','LICENSING','CRITICAL') returning id`,[vacancy])).rows[0].id;
await as(hr,async()=>{
  assert.equal((await check()).status,'BLOCKED');
  await assert.rejects(db.query('select public.record_hr_decision_with_readiness($1,$2,$3,$4,$5,$6,$7,$8)',
    [app,'OFFER','HR wants to proceed despite missing eligibility.','{}','Eligibility remains unverified.',null,
      'We will verify the licence later despite the mandatory rule.',null]));
});
await db.query('delete from public.job_requirements where id=$1',[mandatory]);
await as(hr,async()=>{
  assert.equal((await check()).status,'READY');
  await offer();
  assert.equal((await db.query('select count(*)::int n from public.hr_decision_ledger')).rows[0].n,1);
});
await as(candidate,async()=>{
  assert.equal((await db.query('select count(*)::int n from public.hr_decision_ledger')).rows[0].n,0);
  assert.equal((await db.query('select count(*)::int n from public.decision_readiness_overrides')).rows[0].n,0);
});
assert.ok((await db.query(`select count(*)::int n from public.audit_logs where action='DECISION_READINESS_CHECKED'`)).rows[0].n>=1);
console.log('PASS: HR-only readiness, pending interview/challenge/evidence, mandatory block, fresh final gate and audit');
await db.close();
