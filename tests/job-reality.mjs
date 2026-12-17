import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql as $$
    select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  create function auth.role() returns text language sql as $$
    select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'role',
      nullif(current_setting('request.jwt.claim.role',true),'')) $$;
  create schema storage;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
  grant usage on schema auth to authenticated,service_role;
  grant execute on function auth.uid() to authenticated,service_role;
  grant execute on function auth.role() to authenticated,service_role;
`);
for (const file of readdirSync(new URL('../supabase/migrations/', import.meta.url)).filter(name => name.endsWith('.sql')&&!['202610130002_schedule_interview_recovery.sql','202610130008_schedule_voice_dispatch.sql'].includes(name)).sort()) {
  await db.exec(readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'));
}
const hr = '00000000-0000-4000-8000-000000000021';
const otherHr = '00000000-0000-4000-8000-000000000022';
const candidate = '00000000-0000-4000-8000-000000000023';
const otherCandidate = '00000000-0000-4000-8000-000000000024';
const admin = '00000000-0000-4000-8000-000000000025';
await db.exec(`
  insert into auth.users(id) values ('${hr}'),('${otherHr}'),('${candidate}'),('${otherCandidate}'),('${admin}');
  alter table public.staff_profiles disable trigger staff_change_audit;
  insert into public.staff_profiles(user_id,email,full_name,role) values
    ('${hr}','job-hr@test.invalid','Job HR','HR_MANAGER'),
    ('${otherHr}','other-hr@test.invalid','Other HR','HR_MANAGER'),
    ('${admin}','admin-ops@test.invalid','Admin Ops','SUPER_ADMIN');
  insert into public.hiring_requests(title,department,hiring_manager_id,justification,positions,application_deadline,submitted_by)
    values('Engineer','Engineering','${hr}','A documented need for engineering capacity.',1,current_date+30,'${hr}');
  insert into public.vacancies(hiring_request_id,reference,title,department,location,employment_type,description,application_deadline,created_by)
    select id,'VAC-JOBREALITY','Engineer','Engineering','Remote','FULL_TIME',
      'Build and maintain the engineering platform with documented requirements.',current_date+30,'${hr}'
      from public.hiring_requests;
  insert into public.candidates(email,full_name,auth_user_id) values
    ('candidate-job@test.invalid','Job Candidate','${candidate}'),
    ('other-candidate-job@test.invalid','Other Candidate','${otherCandidate}');
  insert into public.applications(candidate_id,vacancy_id,public_reference,consent_version,consented_at)
    select c.id,v.id,'APP-JOBREALITY0000000001','1',now() from public.candidates c cross join public.vacancies v
    where c.auth_user_id='${candidate}';
  alter table public.staff_profiles enable trigger staff_change_audit;
`);
const vacancy = (await db.query('select id from public.vacancies')).rows[0].id;
const application = (await db.query('select id from public.applications')).rows[0].id;
const as = async (user, fn) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${user}',false);`);
  try { return await fn(); } finally { await db.exec('reset role;'); }
};
const save = (details, items) => db.query('select public.save_hr_job_reality($1,$2::jsonb,$3::jsonb)', [vacancy,JSON.stringify(details),JSON.stringify(items)]);
const item = { title:'API design', description:'Design and document reliable APIs.', expected_work_percentage:40, importance:'HIGH' };
await as(hr, async () => {
  await save({ first_90_days:'Ship one documented API.' },[item]);
  assert.equal((await db.query('select first_90_days from public.job_reality_details')).rows[0].first_90_days,'Ship one documented API.');
  const id=(await db.query('select id from public.job_reality_items')).rows[0].id;
  await save({ first_90_days:'Ship two documented APIs.' },[{...item,expected_work_percentage:50}]);
  assert.equal((await db.query('select id from public.job_reality_items where is_active')).rows[0].id,id);
  await assert.rejects(save({},[{...item,expected_work_percentage:101}]));
  assert.equal((await db.query('select count(*)::int count from public.job_reality_items where is_active')).rows[0].count,1);
});
await as(otherHr, async () => {
  assert.equal((await db.query('select count(*)::int count from public.job_reality_items')).rows[0].count,1);
  await save({ first_90_days:'HR can manage organization-wide job details.' },[item]);
});
const requirement=(await db.query(`insert into public.job_requirements(vacancy_id,requirement_key,requirement_text)
  values('${vacancy}','API','Design reliable APIs') returning id`)).rows[0].id;
await db.query(`insert into public.requirement_evaluations(application_id,job_requirement_id,status,reason,evidence_strength,recommended_action,analysis_version)
  values($1,$2,'PARTIAL','A project example needs more detail.','MODERATE','ADD_PROJECT',1)`, [application,requirement]);
await db.query("update public.applications set stage='REJECTED' where id=$1",[application]);
const report=(await db.query('select id from public.candidate_growth_reports where application_id=$1',[application])).rows[0].id;
const secondVacancy=(await db.query(`insert into public.vacancies(hiring_request_id,reference,title,department,location,employment_type,description,application_deadline,created_by)
  select hiring_request_id,'VAC-LIBRARY2','API Engineer','Engineering','Remote','FULL_TIME',
    'Build and maintain reliable APIs with clear documentation and tests.',current_date+30,'${hr}'
    from public.vacancies where id=$1 returning id`,[vacancy])).rows[0].id;
const secondRequirement=(await db.query(`insert into public.job_requirements(vacancy_id,requirement_key,requirement_text)
  values($1,'API','Build and document APIs') returning id`,[secondVacancy])).rows[0].id;
const secondApplication=(await db.query(`insert into public.applications(candidate_id,vacancy_id,public_reference,consent_version,consented_at)
  select id,$1,'APP-LIBRARY000000000001','1',now() from public.candidates where auth_user_id=$2 returning id`,[secondVacancy,candidate])).rows[0].id;
await as(hr, async () => {
  await db.query('select public.publish_candidate_growth_feedback($1,$2)',[application,'Please add a documented API project to demonstrate deployment work.']);
  await db.query('select public.save_hr_requirement_evidence_rule($1,$2,$3,$4,$5,$6)',[secondRequirement,'TECHNICAL','HIGH','A documented API project or work sample.',true,'FOCUSED_ASSESSMENT']);
  await assert.rejects(db.query('select public.save_hr_requirement_evidence_rule($1,$2,$3,$4,$5,$6)',[secondRequirement,'LEGAL','HIGH','A legal requirement.',true,'HR_REVIEW']));
  await db.query('select public.assign_candidate_assessment_v3($1,$2,$3,$4,$5,$6,$7)',[secondApplication,secondRequirement,'Describe how you would design and test a reliable API.','The API design requirement remains unresolved after reviewing current evidence.','Assess API design decisions, failure handling and test planning.','A documented API design with test strategy and tradeoffs.',30]);
});
await as(candidate, async () => {
  assert.equal((await db.query('select count(*)::int count from public.job_reality_items')).rows[0].count,1);
  await db.query('select public.save_candidate_preferences($1,$2,$3,$4,$5)', ['Backend work','PostgreSQL','Remote','API design','No weekend on-call']);
  assert.equal((await db.query('select count(*)::int count from public.candidate_preferences')).rows[0].count,1);
  await assert.rejects(save({},[item]));
  const ownReport=(await db.query('select less_evidenced,development_suggestions,candidate_visible_feedback from public.candidate_growth_reports')).rows[0];
  assert.equal(ownReport.less_evidenced[0].status,'PARTIAL');
  assert.equal(ownReport.development_suggestions[0].action,'ADD_PROJECT');
  assert.match(ownReport.candidate_visible_feedback,/documented API project/);
  await db.query('select public.save_candidate_growth_action($1,$2,$3,$4)',[report,requirement,'Document an API project','IN_PROGRESS']);
  assert.equal((await db.query('select count(*)::int count from public.candidate_growth_actions')).rows[0].count,1);
  const library=(await db.query('select public.save_candidate_library_item($1,$2,$3,$4,$5,$6,$7) id',
    [null,'PROJECT','Booking API','Designed and tested a booking API.',['API design'],'https://example.org/booking',null])).rows[0].id;
  await db.query('select public.link_candidate_library_item($1,$2,$3)',[library,secondApplication,secondRequirement]);
  const revised=(await db.query('select public.save_candidate_library_item($1,$2,$3,$4,$5,$6,$7) id',
    [library,'PROJECT','Booking API','Designed, tested and documented a booking API.',['API design'],'https://example.org/booking',null])).rows[0].id;
  assert.notEqual(revised,library);
  assert.equal((await db.query('select count(*)::int count from public.candidate_evidence_library_links where library_id=$1',[library])).rows[0].count,1);
  assert.equal((await db.query('select count(*)::int count from public.candidate_evidence_library where archived_at is null')).rows[0].count,1);
  for (let n=0;n<10;n++) await db.query('select public.begin_candidate_assistant_run($1)',[application]);
  await assert.rejects(db.query('select public.begin_candidate_assistant_run($1)',[application]));
});
await as(otherHr,async()=>{
  assert.equal((await db.query('select count(*)::int count from public.candidate_preferences')).rows[0].count,1);
});
const linkedLibrary=(await db.query('select library_id from public.candidate_evidence_library_links where application_id=$1',[secondApplication])).rows[0].library_id;
const suggestion=(await db.query(`insert into public.candidate_capability_suggestions(candidate_id,application_id,library_id,capability,rationale,provider,model,prompt_version)
  select candidate_id,$1,$2,'Backend API Development','The booking API project describes API design and testing.','GROQ','test-model','test-v1'
  from public.applications where id=$1 returning id`,[secondApplication,linkedLibrary])).rows[0].id;
await as(hr, async()=>{
  await db.query('select public.review_candidate_library_item($1,$2,$3,$4)',[linkedLibrary,secondApplication,'VERIFIED','Reviewed the documented API project and its supporting work.']);
});
assert.equal((await db.query('select verification_state from public.candidate_evidence_library where id=$1',[linkedLibrary])).rows[0].verification_state,'VERIFIED');
await as(otherHr, async()=>{
  await db.query('select public.review_candidate_library_item($1,$2,$3,$4)',[linkedLibrary,secondApplication,'VERIFIED','HR reviewed the candidate evidence across the organization.']);
});
await as(otherCandidate, async()=>{
  await assert.rejects(db.query('select public.decide_candidate_capability_suggestion($1,true)',[suggestion]));
});
await as(candidate, async()=>{
  await db.query('select public.decide_candidate_capability_suggestion($1,true)',[suggestion]);
  assert.equal((await db.query("select count(*)::int count from public.candidate_claims where capability='Backend API Development'")).rows[0].count,1);
  await assert.rejects(db.query('select public.decide_candidate_capability_suggestion($1,true)',[suggestion]));
});
const currentLibrary=(await db.query('select id from public.candidate_evidence_library where archived_at is null')).rows[0].id;
const semanticSuggestion=(await db.query(`insert into public.candidate_requirement_link_suggestions(candidate_id,application_id,library_id,requirement_id,relationship,rationale,provider,model,prompt_version)
  select candidate_id,$1,$2,$3,'ALTERNATIVE','The booking API project is relevant practical evidence.','GROQ','test-model','test-v1'
  from public.applications where id=$1 returning id`,[secondApplication,currentLibrary,secondRequirement])).rows[0].id;
await as(otherCandidate, async()=>{
  await assert.rejects(db.query('select public.decide_candidate_requirement_link_suggestion($1,true)',[semanticSuggestion]));
});
await as(candidate, async()=>{
  await db.query('select public.decide_candidate_requirement_link_suggestion($1,true)',[semanticSuggestion]);
  assert.equal((await db.query('select count(*)::int count from public.candidate_evidence_library_links where library_id=$1',[currentLibrary])).rows[0].count,1);
  const challenge=(await db.query('select public.submit_candidate_challenge($1,$2,$3) id',[secondApplication,secondRequirement,'This API project demonstrates the capability more clearly than the initial interpretation.'])).rows[0].id;
  await db.query('select public.attach_candidate_challenge_evidence($1,$2)',[challenge,currentLibrary]);
  assert.equal((await db.query('select count(*)::int count from public.candidate_challenge_evidence')).rows[0].count,1);
});
await as(otherHr, async()=>{assert.equal((await db.query('select count(*)::int count from public.candidate_challenge_evidence')).rows[0].count,1);});
const challengeId=(await db.query('select id from public.candidate_challenges where application_id=$1',[secondApplication])).rows[0].id;
await as(otherHr,async()=>{await db.query('select public.review_candidate_challenge_v2($1,$2,$3)',[challengeId,'PARTIALLY_ACCEPTED','The project supports API design, while production operations remain unclear.']);});
await as(candidate,async()=>{assert.equal((await db.query('select status from public.candidate_challenges where id=$1',[challengeId])).rows[0].status,'PARTIALLY_ACCEPTED');});
await as(otherCandidate, async () => {
  assert.equal((await db.query('select count(*)::int count from public.job_reality_items')).rows[0].count,0);
  assert.equal((await db.query('select count(*)::int count from public.candidate_preferences')).rows[0].count,0);
  assert.equal((await db.query('select count(*)::int count from public.candidate_growth_reports')).rows[0].count,0);
  assert.equal((await db.query('select count(*)::int count from public.candidate_evidence_library')).rows[0].count,0);
  assert.equal((await db.query('select count(*)::int count from public.candidate_challenge_evidence')).rows[0].count,0);
  await assert.rejects(db.query('select public.begin_candidate_assistant_run($1)',[application]));
});
await as(candidate,async()=>{
  await assert.rejects(db.query('select public.hr_evidence_control_summary()'));
  await assert.rejects(db.query('select public.hr_evidence_process_analytics()'));
  await assert.rejects(db.query('select public.admin_operational_summary()'));
  await assert.rejects(db.query('select public.resolve_requirement_manually($1,$2,$3,$4,$5)',
    [secondApplication,secondRequirement,'SUPPORTED','Candidate cannot record this human evidence conclusion.','No material uncertainty remains.']));
  await assert.rejects(db.query('select public.record_hr_decision($1,$2,$3,$4,$5,$6)',
    [secondApplication,'SHORTLIST','Candidate cannot record a hiring decision. No verified HR review.','{}','Uncertainty remains.',null]));
});
await as(admin,async()=>{
  const operations=(await db.query('select public.admin_operational_summary() value')).rows[0].value;
  assert.equal(operations.ai_failed_24h,0);
  await assert.rejects(db.query('select public.hr_evidence_control_summary()'));
});
await as(otherHr,async()=>{
  assert.equal((await db.query('select count(*)::int count from public.applications')).rows[0].count,2);
  assert.equal((await db.query('select count(*)::int count from public.candidate_evidence_library_links where application_id=$1',[secondApplication])).rows[0].count,2);
});
await as(hr,async()=>{
  const summary=(await db.query('select public.hr_evidence_control_summary() value')).rows[0].value;
  assert.equal(summary.active_applications,1);
  await assert.rejects(db.query('select public.admin_operational_summary()'));
  const analytics=(await db.query('select public.hr_evidence_process_analytics() value')).rows[0].value;
  assert.equal(analytics.applications,2);
  await db.query('select public.resolve_requirement_manually($1,$2,$3,$4,$5)',
    [secondApplication,secondRequirement,'SUPPORTED','Reviewed the candidate project and documented work sample.','The production deployment context remains uncertain.']);
  const evaluation=(await db.query('select id from public.requirement_evaluations where application_id=$1 order by analysis_version desc limit 1',[secondApplication])).rows[0].id;
  await db.query('select public.record_hr_interview_evidence($1,$2,$3,$4,$5,$6,$7,$8)',
    [secondApplication,secondRequirement,null,'How did you test the API?','Candidate described integration and failure testing.','The candidate explained the test design with concrete examples.','API test approach and observed results.','SUPPORTED']);
  await db.query('select public.record_hr_decision($1,$2,$3,$4,$5,$6)',
    [secondApplication,'SHORTLIST','The candidate supplied a relevant project and human-reviewed API evidence.',[evaluation],'Production deployment still needs discussion.', 'Private HR planning note.']);
  assert.equal((await db.query('select count(*)::int count from public.hr_decision_ledger')).rows[0].count,1);
  assert.equal((await db.query('select count(*)::int count from public.hr_interview_evidence')).rows[0].count,1);
  await db.query('select public.request_candidate_evidence_v2($1,$2,$3,$4,$5,$6)',
    [secondApplication,secondRequirement,'Please share a short API project report.','The production deployment context remains unclear.',['PROJECT_REPORT'],null]);
});
await as(candidate,async()=>{
  assert.equal((await db.query('select count(*)::int count from public.hr_decision_ledger')).rows[0].count,0);
  assert.equal((await db.query('select count(*)::int count from public.hr_interview_evidence')).rows[0].count,0);
  await assert.rejects(db.query('select public.review_evidence_request($1,$2,$3)',
    [(await db.query('select id from public.evidence_requests limit 1')).rows[0].id,'RESOLVED','Candidate cannot resolve a request.']));
  await db.query('select public.submit_candidate_evidence_v2($1,$2,$3,$4,$5)',
    [secondApplication,secondRequirement,'This project report describes API testing and deployment responsibilities.',null,null]);
  assert.equal((await db.query('select status from public.evidence_requests limit 1')).rows[0].status,'SUBMITTED');
});
const additional=(await db.query('insert into public.job_requirements(vacancy_id,requirement_key,requirement_text) values($1,$2,$3) returning id',
  [secondVacancy,'SYSTEM_DESIGN','Design a resilient service interface'])).rows[0].id;
await as(hr,async()=>{
  const id=(await db.query('select id from public.evidence_requests limit 1')).rows[0].id;
  await assert.rejects(db.query("update public.audit_logs set action='ALTERED' where action='HR_DECISION_RECORDED'"));
  await db.query('select public.review_evidence_request($1,$2,$3)',[id,'UNDER_REVIEW','The submitted report is undergoing human evidence review.']);
  await db.query('select public.review_evidence_request($1,$2,$3)',[id,'RESOLVED','The report was reviewed and the request is complete.']);
  await assert.rejects(db.query('select public.move_application($1,$2,$3)',[secondApplication,'REJECTED','A direct decision would bypass the required ledger.']));
  await db.query('select public.advance_hr_application($1,$2,$3)',[secondApplication,'FINAL_REVIEW','HR completed the structured evidence and interview review.']);
  await db.query('select public.save_hr_requirement_evidence_rule($1,$2,$3,$4,$5,$6)',
    [additional,'TECHNICAL','HIGH','A short system design scenario. ',false,'FOCUSED_ASSESSMENT']);
  const assigned=(await db.query('select public.assign_candidate_assessment_v3($1,$2,$3,$4,$5,$6,$7) id',
    [secondApplication,additional,'Outline a resilient API design and explain failure handling.','The important system design requirement remains unresolved after reviewing existing evidence.','Assess the design tradeoffs, failure handling, and clear reasoning.','A design outline with explicit reliability decisions and tradeoffs.',30])).rows[0].id;
  assert.equal((await db.query('select estimated_minutes from public.assessments where id=$1',[assigned])).rows[0].estimated_minutes,30);
});
await db.exec("set role service_role; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false);");
try{
  await db.query('select public.save_hr_interview_plan($1,$2,$3::jsonb,$4,$5)',
    [secondApplication,hr,JSON.stringify([{requirement_id:additional,question:'How would you make this service resilient?',why:'System design remains unresolved.',expected_evidence:'A specific failure-handling design.',follow_up:'How would you test recovery?'}]),'Draft for HR review only.','test-model']);
}finally{await db.exec("reset role; select set_config('request.jwt.claims','',false);");}
await as(hr,async()=>{assert.equal((await db.query('select count(*)::int count from public.hr_interview_plans')).rows[0].count,1);});
await as(candidate,async()=>{assert.equal((await db.query('select count(*)::int count from public.hr_interview_plans')).rows[0].count,0);});
console.log('PASS: scoped Job Reality, candidate recovery, HR decisions and resolutions, interview plans, admin analytics, RLS and audit');
