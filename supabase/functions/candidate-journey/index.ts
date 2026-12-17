import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? 'http://localhost:5173';
const localOrigin = /^http:\/\/(localhost|127\.0\.0\.1):5173$/.test(allowedOrigin);

Deno.serve(async request => {
  const origin = request.headers.get('Origin');
  const corsHeaders = {
    'Access-Control-Allow-Origin': localOrigin && /^http:\/\/(localhost|127\.0\.0\.1):517[34]$/.test(origin ?? '') ? origin! : allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin',
  };
  const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  if (!supabaseUrl || !anonKey || !serviceKey) return respond({ error: 'Journey service is unavailable' }, 503);
  if (!authorization?.startsWith('Bearer ')) return respond({ error: 'Sign in with your email code first' }, 401);

  const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: { user }, error: authError } = await caller.auth.getUser();
  if (authError || !user || !user.email || !user.email_confirmed_at) return respond({ error: 'Verified candidate sign-in required' }, 401);

  const email = user.email.trim().toLowerCase();

  const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: staff } = await admin.from('staff_profiles').select('user_id').eq('user_id', user.id).maybeSingle();
  if (staff) return respond({ error: 'Candidate account required' }, 403);
  // A confirmed Auth email may claim only the candidate row with that same normalized email.
  // The conditional update is atomic and cannot take over an already linked profile.
  const { error: linkError } = await admin.from('candidates').update({ auth_user_id: user.id })
    .eq('normalized_email', email).is('auth_user_id', null).eq('privacy_status', 'ACTIVE')
    .select('id').maybeSingle();
  if (linkError && linkError.code !== '23505') return respond({ error: 'Candidate account could not be linked' }, 503);
  let { data: candidate, error: candidateError } = await admin
    .from('candidates')
    .select('id,first_name,last_name,email,phone,location,education,current_status,years_experience,availability,portfolio_url,github_url,linkedin_url,privacy_status')
    .eq('auth_user_id', user.id)
    .eq('privacy_status', 'ACTIVE')
    .maybeSingle();
  // A new verified account receives an empty candidate profile immediately.
  // Existing applications are still linked only by their normalized email above.
  if (!candidate && !candidateError) {
    const rawName = String(user.user_metadata.full_name ?? user.user_metadata.name ?? '').trim().replace(/\s+/g, ' ');
    const nameParts = rawName ? rawName.split(' ') : [];
    const firstName = nameParts[0] || 'Candidate';
    const lastName = nameParts.slice(1).join(' ') || 'User';
    const fullName = `${firstName} ${lastName}`;
    const { error: provisionError } = await admin.from('candidates').insert({
      auth_user_id: user.id, email, full_name: fullName, first_name: firstName, last_name: lastName, privacy_status: 'ACTIVE',
    });
    if (provisionError && provisionError.code !== '23505') {
      console.error('Candidate profile provisioning failed', { code: provisionError.code, message: provisionError.message });
      return respond({ error: 'Candidate profile could not be created' }, 503);
    }
    if (!provisionError) {
      await admin.from('audit_logs').insert({ actor_user_id: user.id, action: 'CANDIDATE_PROFILE_CREATED', entity_type: 'candidate', metadata: { source: 'candidate_account' } });
    }
    ({ data: candidate, error: candidateError } = await admin
      .from('candidates')
      .select('id,first_name,last_name,email,phone,location,education,current_status,years_experience,availability,portfolio_url,github_url,linkedin_url,privacy_status')
      .eq('auth_user_id', user.id)
      .eq('privacy_status', 'ACTIVE')
      .maybeSingle());
  }
  if (candidateError) {
    console.error('Candidate profile lookup failed', { code: candidateError.code, message: candidateError.message });
    return respond({ error: 'Journey status is temporarily unavailable' }, 503);
  }
  if (!candidate) return respond({ error: 'No candidate profile is linked to this verified email' }, 404);

  const { data: applications, error } = await admin
    .from('applications')
    .select('id,stage,applied_at,updated_at,vacancies!inner(title,department,location,slug,requirements,required_skills)')
    .eq('candidate_id', candidate.id)
    .order('updated_at', { ascending: false });
  if (error) {
    console.error('Candidate journey lookup failed', { code: error.code, message: error.message });
    return respond({ error: 'Journey status is temporarily unavailable' }, 503);
  }
  const applicationIds = (applications ?? []).map(item => item.id);
  const { data: interviews, error: interviewsError } = applicationIds.length
    ? await admin.from('interviews').select('application_id,scheduled_at,duration_minutes,status,meeting_url').in('application_id', applicationIds).order('scheduled_at', { ascending: true })
    : { data: [], error: null };
  if (interviewsError) {
    console.error('Candidate interview lookup failed', { code: interviewsError.code, message: interviewsError.message });
    return respond({ error: 'Journey status is temporarily unavailable' }, 503);
  }
  const { data: documents, error: documentsError } = await admin
    .from('candidate_documents')
    .select('id,application_id,kind,original_name,created_at')
    .eq('candidate_id', candidate.id)
    .in('application_id', applicationIds);
  if (documentsError) {
    console.error('Candidate document lookup failed', { code: documentsError.code, message: documentsError.message });
    return respond({ error: 'Journey status is temporarily unavailable' }, 503);
  }

  const { data: events, error: eventsError } = applicationIds.length
    ? await admin.from('application_events').select('application_id,event_type,payload,created_at').in('application_id', applicationIds).order('created_at', { ascending: false }).limit(100)
    : { data: [], error: null };
  if (eventsError) {
    console.error('Candidate journey events lookup failed', { code: eventsError.code, message: eventsError.message });
    return respond({ error: 'Journey status is temporarily unavailable' }, 503);
  }
  const activity = applicationIds.length ? await Promise.all([
    admin.from('application_stage_history').select('application_id,to_stage,changed_at').in('application_id',applicationIds).order('changed_at',{ascending:false}).limit(60),
    admin.from('evidence_requests').select('application_id,status,created_at').in('application_id',applicationIds).order('created_at',{ascending:false}).limit(60),
    admin.from('assessments').select('application_id,status,created_at').in('application_id',applicationIds).order('created_at',{ascending:false}).limit(60),
    admin.from('candidate_evidence').select('application_id,status,created_at').in('application_id',applicationIds).order('created_at',{ascending:false}).limit(60),
    admin.from('candidate_challenges').select('application_id,status,created_at').in('application_id',applicationIds).order('created_at',{ascending:false}).limit(60),
    admin.from('application_cv_interpretations').select('application_id,created_at').in('application_id',applicationIds).order('created_at',{ascending:false}).limit(60),
  ]) : null;
  if(activity?.some(result=>result.error))return respond({error:'Journey status is temporarily unavailable'},503);
  const stageRows=activity?.[0].data??[],requestRows=activity?.[1].data??[],assessmentRows=activity?.[2].data??[];
  const evidenceRows=activity?.[3].data??[],challengeRows=activity?.[4].data??[],interpretationRows=activity?.[5].data??[];

  const stageLabels: Record<string, string> = {
    APPLIED: 'Application received', SCREENING: 'Under review', SHORTLISTED: 'Shortlisted',
    INTERVIEW: 'Interview stage', FINAL_REVIEW: 'Final review', OFFER: 'Offer preparation',
    HIRED: 'Hired', REJECTED: 'Application closed', WITHDRAWN: 'Withdrawn',
  };
  const nextSteps: Record<string, string> = {
    APPLIED: 'The recruitment team will review your application.',
    SCREENING: 'Your application is being reviewed by the recruitment team.',
    SHORTLISTED: 'The team will contact you if an interview is being arranged.',
    INTERVIEW: 'Check your interview details and email for scheduling updates.',
    FINAL_REVIEW: 'The hiring team is completing its review.',
    OFFER: 'The hiring team is preparing the next steps.',
    HIRED: 'HR will contact you about the next steps.',
    REJECTED: 'This application is no longer active.',
    WITHDRAWN: 'This application has been withdrawn.',
  };
  return respond({
    candidate_name: candidate.first_name,
    profile: {
      first_name: candidate.first_name,
      last_name: candidate.last_name,
      email: candidate.email,
      phone: candidate.phone,
      location: candidate.location,
      education: candidate.education,
      current_status: candidate.current_status,
      years_experience: candidate.years_experience,
      availability: candidate.availability,
      portfolio_url: candidate.portfolio_url,
      github_url: candidate.github_url,
      linkedin_url: candidate.linkedin_url,
    },
    profile_completion: [candidate.first_name, candidate.last_name, candidate.email, candidate.phone, candidate.location, candidate.education, candidate.availability].filter(Boolean).length / 7,
    applications: (applications ?? []).map(item => {
      const itemVacancy = Array.isArray(item.vacancies) ? item.vacancies[0] : item.vacancies;
      return {
        id: item.id,
        vacancy_title: itemVacancy.title,
        department: itemVacancy.department,
        location: itemVacancy.location,
        requirements: Array.isArray(itemVacancy.requirements) ? itemVacancy.requirements.filter((value): value is string => typeof value === 'string') : [],
        required_skills: Array.isArray(itemVacancy.required_skills) ? itemVacancy.required_skills.filter((value): value is string => typeof value === 'string') : [],
        stage: item.stage,
        stage_label: stageLabels[item.stage] ?? 'In progress',
        applied_at: item.applied_at,
        updated_at: item.updated_at,
        next_step: ['HIRED','REJECTED','WITHDRAWN'].includes(item.stage) ? nextSteps[item.stage]
          : events?.some(event=>event.application_id===item.id&&event.event_type==='OFFER_ACCEPTED') ? 'Your offer was accepted. HR will share any remaining pre-hire steps.'
          : events?.some(event=>event.application_id===item.id&&event.event_type==='OFFER_DECLINED') ? 'Your offer response was recorded. Contact the recruitment team if you need help.'
          : events?.some(event=>event.application_id===item.id&&event.event_type==='OFFER_SENT') ? 'An offer is available. Review it in your candidate dashboard.'
          : events?.some(event=>event.application_id===item.id&&event.event_type==='INTERVIEW_REPORT_SUBMITTED') ? 'Your interview is complete and the hiring team is reviewing it.'
          : requestRows.some(row=>row.application_id===item.id&&row.status==='OPEN') ? 'An evidence request is waiting for your response.'
          : assessmentRows.some(row=>row.application_id===item.id&&row.status==='ASSIGNED') ? 'A focused assessment is waiting for your response.'
          : evidenceRows.some(row=>row.application_id===item.id&&row.status==='UNVERIFIED') ? 'Your submitted evidence is awaiting HR review.'
          : nextSteps[item.stage] ?? 'The recruitment team will share the next update.',
      };
    }),
    documents: (documents ?? []).map(document => ({ id: document.id, kind: document.kind, original_name: document.original_name, created_at: document.created_at })),
    interviews: (interviews ?? []).map(interview => ({ application_id: interview.application_id, scheduled_at: interview.scheduled_at, duration_minutes: interview.duration_minutes, status: interview.status, meeting_url: interview.status === 'SCHEDULED' ? interview.meeting_url : null })),
    timeline: [
      ...(events??[]).map(event=>({application_id:event.application_id,
        label:({APPLICATION_SUBMITTED:'Application received',INTERVIEW_REPORT_SUBMITTED:'Interview completed · Under HR review',INTERVIEW_REPORT_RETURNED:'The team requested an interview follow-up',NEXT_INTERVIEW_ROUND_APPROVED:'Next interview stage approved',APPLICATION_MOVED_TO_FINAL_REVIEW:'Application moved to final review',APPLICATION_CLOSED:'Application closed',OFFER_SENT:'Offer available',OFFER_ACCEPTED:'Offer accepted',OFFER_DECLINED:'Offer declined',HIRING_COMPLETED:'Hiring completed'} as Record<string,string>)[event.event_type]??'Application updated',feedback:typeof event.payload?.candidate_feedback==='string'?event.payload.candidate_feedback:undefined,occurred_at:event.created_at})),
      ...stageRows.map(row=>({application_id:row.application_id,label:stageLabels[row.to_stage]??'Application stage updated',occurred_at:row.changed_at})),
      ...requestRows.map(row=>({application_id:row.application_id,label:row.status==='OPEN'?'Evidence requested':'Evidence request updated',occurred_at:row.created_at})),
      ...assessmentRows.map(row=>({application_id:row.application_id,label:'Focused assessment assigned',occurred_at:row.created_at})),
      ...evidenceRows.map(row=>({application_id:row.application_id,label:'Evidence submitted for HR review',occurred_at:row.created_at})),
      ...challengeRows.map(row=>({application_id:row.application_id,label:'Interpretation challenge submitted',occurred_at:row.created_at})),
      ...interpretationRows.map(row=>({application_id:row.application_id,label:'CV interpretation confirmed',occurred_at:row.created_at})),
    ].sort((a,b)=>Date.parse(b.occurred_at)-Date.parse(a.occurred_at)).slice(0,100),
  });
});
