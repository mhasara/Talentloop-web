import {createClient} from 'https://esm.sh/@supabase/supabase-js@2';
import {voiceProvider} from '../_shared/voice-provider.ts';

const escapeHtml=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]??char));
async function sendBookingNotice(input:{email:string;name:string;job:string;deadline:string;timezone:string;expired:boolean}){
  const apiKey=Deno.env.get('RESEND_API_KEY'),from=Deno.env.get('CANDIDATE_EMAIL_FROM');
  if(!apiKey||!from)throw new Error('EMAIL_NOT_CONFIGURED');
  const appUrl=Deno.env.get('PUBLIC_APP_URL')??Deno.env.get('ALLOWED_ORIGIN');
  if(!appUrl)throw new Error('PUBLIC_APP_URL_NOT_CONFIGURED');
  const dashboardUrl=`${appUrl.replace(/\/$/,'')}/candidate/dashboard`;
  const deadlineText=new Date(input.deadline).toLocaleString('en-US',{timeZone:input.timezone,weekday:'long',month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
  const subject=input.expired?`Your ${input.job} interview booking deadline has passed`:`Reminder: book your ${input.job} interview`;
  const text=input.expired
    ?`Hi ${input.name},\n\nThe booking deadline for your ${input.job} interview (${deadlineText}, ${input.timezone}) has passed, and we do not have a confirmed time. If you are still interested, reply to this email or contact HR to request new interview times.\n\nOpen your candidate dashboard: ${dashboardUrl}`
    :`Hi ${input.name},\n\nPlease choose an interview time for ${input.job} before ${deadlineText} (${input.timezone}).\n\nOpen your candidate dashboard: ${dashboardUrl}\n\nIf you need help, reply to this email.`;
  const html=input.expired
    ?`<p>Hi ${escapeHtml(input.name)},</p><p>The booking deadline for your <strong>${escapeHtml(input.job)}</strong> interview (<strong>${escapeHtml(deadlineText)} (${escapeHtml(input.timezone)})</strong>) has passed, and we do not have a confirmed time.</p><p>If you are still interested, reply to this email or contact HR to request new interview times.</p><p><a href="${escapeHtml(dashboardUrl)}">Open your candidate dashboard</a></p>`
    :`<p>Hi ${escapeHtml(input.name)},</p><p>Please choose an interview time for <strong>${escapeHtml(input.job)}</strong> before <strong>${escapeHtml(deadlineText)} (${escapeHtml(input.timezone)})</strong>.</p><p><a href="${escapeHtml(dashboardUrl)}">Open your candidate dashboard</a></p><p>If you need help, reply to this email.</p>`;
  const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},body:JSON.stringify({from,to:[input.email],subject,text,html})});
  if(!response.ok){
    let providerMessage='';
    try{const payload=await response.json();providerMessage=String(payload.message??payload.error??payload.name??'').replace(/[\r\n]/g,' ').slice(0,100);}catch{/* Provider may return plain text or an empty body. */}
    throw new Error(`EMAIL_PROVIDER_REJECTED_${response.status}${providerMessage?`_${providerMessage}`:''}`);
  }
}

Deno.serve(async request=>{
  const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),url=Deno.env.get('SUPABASE_URL'),token=request.headers.get('x-scheduler-token');
  if(!secret||!url||!token)return new Response(JSON.stringify({error:'Unauthorized'}),{status:401});
  const admin=createClient(url,secret,{auth:{persistSession:false}});
  const verified=await admin.rpc('verify_interview_scheduler_token',{p_token:token});
  if(verified.error||verified.data!==true)return new Response(JSON.stringify({error:'Unauthorized'}),{status:401});
  const {data:expiryEmails,error:expiryQueueError}=await admin.rpc('queue_expired_candidate_booking_emails');
  if(expiryQueueError){console.error('Could not queue expired booking emails',{code:expiryQueueError.code,message:expiryQueueError.message});return new Response(JSON.stringify({error:'Expiry email queue failed'}),{status:500});}
  const {data,error}=await admin.rpc('process_interview_scheduling_recovery');
  if(error){console.error('Interview recovery RPC failed',{code:error.code,message:error.message,details:error.details});return new Response(JSON.stringify({error:'Recovery failed'}),{status:500});}

  // Claim one reminder event per request before sending, so overlapping scheduler
  // invocations cannot send duplicate messages.
  const {data:reminders, error:reminderQueryError}=await admin.from('interview_schedule_events').select('id,scheduling_request_id,event_type').in('event_type',['CANDIDATE_BOOKING_REMINDER','CANDIDATE_BOOKING_EXPIRED']).is('metadata->>email_status',null).limit(20);
  if(reminderQueryError)console.error('Booking email lookup failed',{code:reminderQueryError.code,message:reminderQueryError.message});
  let remindersSent=0,remindersFailed=0;
  for(const reminder of reminders??[]){
    const {data:claimed}=await admin.from('interview_schedule_events').update({metadata:{email_status:'SENDING'}}).eq('id',reminder.id).is('metadata->>email_status',null).select('id').maybeSingle();
    if(!claimed)continue;
    const [{data:context,error:contextError},{data:booking,error:bookingError}]=await Promise.all([
      admin.from('interview_scheduling_requests').select('booking_deadline,timezone,status,applications!inner(candidates!inner(full_name,email),vacancies!inner(title))').eq('id',reminder.scheduling_request_id).maybeSingle(),
      admin.from('interview_bookings').select('status').eq('scheduling_request_id',reminder.scheduling_request_id).eq('status','CONFIRMED').maybeSingle(),
    ]);
    const nested=context as unknown as {booking_deadline:string;timezone:string;status:string;applications:{candidates:{full_name:string;email:string};vacancies:{title:string}}}|null;
    const expired=reminder.event_type==='CANDIDATE_BOOKING_EXPIRED';
    try{
      const deadlinePassed=nested&&new Date(nested.booking_deadline)<=new Date();
      const activeStatus=nested&&(nested.status==='WAITING_CANDIDATE'||(expired&&nested.status==='EXPIRED'));
      if(contextError||bookingError||booking||!nested||!activeStatus||(expired?!deadlinePassed:deadlinePassed))throw new Error('BOOKING_EMAIL_NO_LONGER_ELIGIBLE');
      await sendBookingNotice({email:nested.applications.candidates.email,name:nested.applications.candidates.full_name,job:nested.applications.vacancies.title,deadline:nested.booking_deadline,timezone:nested.timezone,expired});
      await admin.from('interview_schedule_events').update({metadata:{email_status:'SENT',sent_at:new Date().toISOString()}}).eq('id',reminder.id);remindersSent++;
    }catch(sendError){
      const reason=sendError instanceof Error?sendError.message:'UNKNOWN';
      await admin.from('interview_schedule_events').update({metadata:{email_status:'FAILED',failure_reason:reason.slice(0,160),failed_at:new Date().toISOString()}}).eq('id',reminder.id);
      console.error('Candidate booking reminder email failed',{eventId:reminder.id,reason});remindersFailed++;
    }
  }

  const {data:queued}=await admin.from('voice_contact_attempts').select('id,scheduling_request_id,candidate_id,consent_verified,status').eq('status','QUEUED').limit(20);
  let started=0,failed=0,claimed=0;
  for(const attempt of queued??[]){
    // Claim each row before any provider request so overlapping cron invocations cannot place duplicate calls.
    const {data:claim}=await admin.from('voice_contact_attempts').update({status:'CLAIMED'}).eq('id',attempt.id).eq('status','QUEUED').select('id').maybeSingle();
    if(!claim)continue;
    claimed++;
    const [{data:candidate},{data:requestRow},{data:booking},{data:scheduling}]=await Promise.all([
      admin.from('candidates').select('phone').eq('id',attempt.candidate_id).maybeSingle(),
      admin.from('interview_scheduling_requests').select('application_id,applications!inner(vacancies!inner(title))').eq('id',attempt.scheduling_request_id).maybeSingle(),
      admin.from('interview_bookings').select('confirmation_source,status').eq('scheduling_request_id',attempt.scheduling_request_id).maybeSingle(),
      admin.from('interview_scheduling_requests').select('status,booking_deadline').eq('id',attempt.scheduling_request_id).maybeSingle(),
    ]);
    const title=((requestRow as {applications?:{vacancies?:{title?:string}}})?.applications?.vacancies?.title)??'your application';
    const confirmation=booking?.status==='CONFIRMED'&&booking.confirmation_source==='WEB';
    const eligible=attempt.consent_verified&&candidate?.phone&&scheduling&&(confirmation?scheduling.status==='CONFIRMED':scheduling.status==='WAITING_CANDIDATE'&&new Date(scheduling.booking_deadline)<=new Date());
    try{
      if(!eligible)throw new Error('FOLLOWUP_NO_LONGER_ELIGIBLE');
      const result=await voiceProvider().createSchedulingCall({attemptId:attempt.id,candidatePhone:candidate.phone,companyName:'Recruitment System',jobTitle:title,flow:confirmation?'POST_BOOKING_CONFIRMATION':'BOOKING'});
      await admin.from('voice_contact_attempts').update({provider:'TWILIO',status:'STARTED',external_call_id:result.externalCallId,started_at:new Date().toISOString()}).eq('id',attempt.id).eq('status','CLAIMED');
      started++;
    }catch(error){
      const reason=error instanceof Error?error.message:'UNKNOWN';
      console.error('Scheduling call failed',{attemptId:attempt.id,reason});failed++;
      await admin.from('voice_contact_attempts').update({status:'FAILED',outcome:'FAILED',ended_at:new Date().toISOString()}).eq('id',attempt.id).eq('status','CLAIMED');
      await admin.from('scheduling_exceptions').upsert({scheduling_request_id:attempt.scheduling_request_id,exception_type:'VOICE_FOLLOWUP_FAILED',suggested_action:`Automated call failed (${reason}). Review the request and contact the candidate through an approved channel.`,status:'OPEN'},{onConflict:'scheduling_request_id,exception_type,status'});
    }
  }
  return new Response(JSON.stringify({...data,expiry_emails_queued:expiryEmails??0,reminders_sent:remindersSent,reminders_failed:remindersFailed,claimed,started,failed}),{headers:{'Content-Type':'application/json'}});
});
