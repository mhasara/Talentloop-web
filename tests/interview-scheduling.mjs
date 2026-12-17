import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const migration=readFileSync(new URL('../supabase/migrations/202610130001_interview_scheduling.sql',import.meta.url),'utf8');
test('booking is locked and atomically changes only available slots',()=>{assert.match(migration,/from public\.interview_slots where id=p_slot for update/);assert.match(migration,/where id=p_slot and status='AVAILABLE'/);assert.match(migration,/That time was just booked/);});
test('interviewer access is assignment scoped',()=>{assert.match(migration,/is_assigned_interviewer/);assert.match(migration,/interviewer_id=auth\.uid\(\)/);assert.doesNotMatch(migration,/INTERVIEWER.+record_hr_decision/s);});
test('voice recovery requires consent, hours and attempt limit',()=>{assert.match(migration,/automated_voice_contact_consent/);assert.match(migration,/attempts<settings\.max_voice_attempts/);assert.match(migration,/calling_hour_start/);});
test('slot calculation is deterministic',()=>{assert.match(migration,/generate_series/);assert.match(migration,/count\(distinct a\.interviewer_id\)/);assert.doesNotMatch(migration,/GROQ.+calculate_interview_slots/s);});

test('final interviewer response automatically publishes candidate slots',()=>{
  const automatic=readFileSync(new URL('../supabase/migrations/202610130006_automatic_candidate_slot_delivery.sql',import.meta.url),'utf8');
  assert.match(automatic,/if all_ready then generated:=public\.generate_interview_slots_internal\(p_request,actor\)/);
  assert.match(automatic,/set status='WAITING_CANDIDATE'/);
  assert.match(automatic,/'CANDIDATE_INVITED',true/);
  assert.match(automatic,/'delivery','AUTOMATIC'/);
  assert.match(automatic,/if made=0 then[\s\S]+set status='CONFLICT'/);
});

test('deadline recovery queues consent-gated voice confirmation and keeps atomic booking',()=>{
  const recovery=readFileSync(new URL('../supabase/migrations/202610130007_deadline_voice_recovery.sql',import.meta.url),'utf8');
  assert.match(recovery,/booking_deadline<=now\(\).*automated_voice_contact_consent/s);
  assert.match(recovery,/req\.phone is not null/);
  assert.match(recovery,/calling_hour_start/);
  assert.match(recovery,/attempts<settings\.max_voice_attempts/);
  assert.match(recovery,/p_source='VOICE'.*interval '24 hours'/);
  assert.match(recovery,/from public\.interview_slots where id=p_slot for update/);
});

test('confirmed web bookings queue one consent-gated voice reminder without changing booking',()=>{
  const recovery=readFileSync(new URL('../supabase/migrations/202610220001_post_booking_voice_confirmation.sql',import.meta.url),'utf8');
  assert.match(recovery,/b\.confirmation_source='WEB'/);
  assert.match(recovery,/b\.confirmed_at<=now\(\)-interval '5 minutes'/);
  assert.match(recovery,/not exists\(select 1 from public\.voice_contact_attempts v where v\.scheduling_request_id=r\.id\)/);
  assert.match(recovery,/coalesce\(p\.automated_voice_contact_consent,false\) and c\.phone is not null/);
  const webhook=readFileSync(new URL('../supabase/functions/voice-scheduling-webhook/index.ts',import.meta.url),'utf8');
  const confirmation=webhook.slice(webhook.indexOf("if(callFlow==='confirmation')"),webhook.indexOf("const {data:attempt}=await admin.from('voice_contact_attempts').select('id,scheduling_request_id,candidate_id,consent_verified,status')"));
  assert.match(confirmation,/CONFIRMED_BY_CANDIDATE/);
  assert.match(confirmation,/Your interview remains booked/);
  assert.doesNotMatch(confirmation,/book_interview_slot|update\(\{[^}]*status:'CONFIRMED'/);
});

test('scheduled dispatch claims queued attempts and rechecks consent and eligibility before dialing',()=>{
  const worker=readFileSync(new URL('../supabase/functions/process-scheduling-recovery/index.ts',import.meta.url),'utf8');
  assert.match(worker,/\.eq\('status','QUEUED'\)\.select\('id'\)/);
  assert.match(worker,/attempt\.consent_verified/);
  assert.match(worker,/scheduling\.status==='WAITING_CANDIDATE'/);
  assert.match(worker,/booking_deadline\)<=new Date\(\)/);
  assert.match(worker,/status:'CLAIMED'/);
  const webhook=readFileSync(new URL('../supabase/functions/voice-scheduling-webhook/index.ts',import.meta.url),'utf8');
  assert.match(webhook,/x-twilio-signature/);
  assert.match(webhook,/external_call_id/);
  assert.match(webhook,/callStatus==='in-progress'/);
  assert.match(webhook,/CallSid/);
});
