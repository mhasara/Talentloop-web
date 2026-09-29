import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? 'http://localhost:5173';
const corsHeaders = {
  'Access-Control-Allow-Origin': allowedOrigin,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
};

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return respond({ error: 'Journey service is unavailable' }, 503);

  let body: { reference?: unknown; email?: unknown };
  try { body = await request.json() as { reference?: unknown; email?: unknown }; }
  catch { return respond({ error: 'Enter your reference and email address' }, 400); }

  const reference = typeof body.reference === 'string' ? body.reference.trim().toUpperCase() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^APP-[A-Z0-9]{20}$/.test(reference) || !/^\S+@\S+\.\S+$/.test(email)) {
    return respond({ error: 'Enter a valid application reference and email address' }, 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: application, error } = await admin
    .from('applications')
    .select('id,public_reference,stage,applied_at,updated_at,candidates!inner(first_name,normalized_email,privacy_status),vacancies!inner(title,department,location)')
    .eq('public_reference', reference)
    .eq('candidates.normalized_email', email)
    .neq('candidates.privacy_status', 'ANONYMIZED')
    .maybeSingle();
  if (error) {
    console.error('Candidate journey lookup failed', { code: error.code, message: error.message });
    return respond({ error: 'Journey status is temporarily unavailable' }, 503);
  }
  if (!application) return respond({ error: 'We could not find an application with those details' }, 404);

  const { data: events, error: eventsError } = await admin
    .from('application_events')
    .select('event_type,created_at')
    .eq('application_id', application.id)
    .order('created_at', { ascending: true });
  if (eventsError) {
    console.error('Candidate journey events lookup failed', { code: eventsError.code, message: eventsError.message });
    return respond({ error: 'Journey status is temporarily unavailable' }, 503);
  }

  const stageLabels: Record<string, string> = {
    APPLIED: 'Application received', SCREENING: 'Under review', SHORTLISTED: 'Shortlisted',
    INTERVIEW: 'Interview stage', FINAL_REVIEW: 'Final review', OFFER: 'Offer stage',
    HIRED: 'Hired', REJECTED: 'Application closed', WITHDRAWN: 'Withdrawn',
  };
  const nextSteps: Record<string, string> = {
    APPLIED: 'The recruitment team will review your application.',
    SCREENING: 'Your application is being reviewed by the recruitment team.',
    SHORTLISTED: 'The team will contact you if an interview is being arranged.',
    INTERVIEW: 'Check your email for interview scheduling updates.',
    FINAL_REVIEW: 'The hiring team is completing its review.',
    OFFER: 'The recruitment team will contact you with next steps.',
    HIRED: 'The team will contact you about onboarding.',
    REJECTED: 'This application is no longer active.',
    WITHDRAWN: 'This application has been withdrawn.',
  };
  const candidate = Array.isArray(application.candidates) ? application.candidates[0] : application.candidates;
  const vacancy = Array.isArray(application.vacancies) ? application.vacancies[0] : application.vacancies;
  return respond({
    application_reference: application.public_reference,
    candidate_name: candidate.first_name,
    vacancy_title: vacancy.title,
    department: vacancy.department,
    location: vacancy.location,
    stage: application.stage,
    stage_label: stageLabels[application.stage] ?? 'In progress',
    applied_at: application.applied_at,
    updated_at: application.updated_at,
    next_step: nextSteps[application.stage] ?? 'The recruitment team will share the next update.',
    timeline: (events ?? []).map(event => ({
      label: event.event_type === 'APPLICATION_SUBMITTED' ? 'Application received' : 'Application updated',
      occurred_at: event.created_at,
    })),
  });
});
