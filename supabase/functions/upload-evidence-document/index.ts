import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const configuredOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? 'http://localhost:5173';
const local = /^http:\/\/(localhost|127\.0\.0\.1):5173$/.test(configuredOrigin);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxBytes = 10 * 1024 * 1024;

Deno.serve(async request => {
  const origin = request.headers.get('Origin');
  const allowed = !origin || origin === configuredOrigin || (local && /^http:\/\/(localhost|127\.0\.0\.1):517[34]$/.test(origin));
  const headers = { 'Access-Control-Allow-Origin': origin && allowed ? origin : configuredOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin', 'Cache-Control': 'no-store' };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
  if (!allowed) return reply({ error: 'Origin not allowed' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { headers });
  if (request.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  if (Number(request.headers.get('Content-Length') ?? 0) > maxBytes + 65536) return reply({ error: 'File is too large' }, 413);
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  if (!url || !anon || !service) return reply({ error: 'Upload unavailable' }, 503);
  if (!authorization?.startsWith('Bearer ')) return reply({ error: 'Sign in required' }, 401);
  const caller = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: { user }, error: authError } = await caller.auth.getUser();
  if (authError || !user?.email_confirmed_at) return reply({ error: 'Verified sign-in required' }, 401);
  let form: FormData;
  try { form = await request.formData(); } catch { return reply({ error: 'Invalid upload' }, 400); }
  const applicationId = form.get('applicationId'), requirementId = form.get('requirementId');
  const description = form.get('description'), link = form.get('link'), file = form.get('file');
  if (typeof applicationId !== 'string' || !uuid.test(applicationId) || typeof requirementId !== 'string' || !uuid.test(requirementId)
    || !(file instanceof File) || typeof description !== 'string' || typeof link !== 'string') return reply({ error: 'Invalid evidence submission' }, 400);
  if (file.size < 1 || file.size > maxBytes || file.type !== 'application/pdf') return reply({ error: 'Choose a PDF smaller than 10 MB' }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') return reply({ error: 'File is not a PDF' }, 400);
  const { data: application } = await caller.from('applications').select('id,candidate_id,stage').eq('id', applicationId).maybeSingle();
  const { data: requirement } = await caller.from('job_requirements').select('id,vacancy_id').eq('id', requirementId).maybeSingle();
  const { data: appScope } = await caller.from('applications').select('vacancy_id').eq('id', applicationId).maybeSingle();
  const { data: ownsCandidate } = application ? await caller.rpc('is_candidate_owner', { p_candidate: application.candidate_id }) : { data: false };
  if (!application || !requirement || !appScope || requirement.vacancy_id !== appScope.vacancy_id
    || ownsCandidate !== true || ['HIRED','REJECTED','WITHDRAWN'].includes(application.stage)) return reply({ error: 'Active application and requirement required' }, 403);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const path = `${applicationId}/evidence/${crypto.randomUUID()}.pdf`;
  const { error: uploadError } = await admin.storage.from('candidate-private').upload(path, bytes, { contentType: 'application/pdf', upsert: false });
  if (uploadError) return reply({ error: 'Document upload failed' }, 503);
  const filename = Array.from(file.name).filter(char => char !== '/' && char !== '\\' && char.charCodeAt(0) >= 32).join('').trim().slice(0, 180) || 'evidence.pdf';
  const { data: document, error: documentError } = await admin.from('candidate_documents').insert({
    candidate_id: application.candidate_id, application_id: applicationId, kind: 'OTHER',
    storage_path: path, mime_type: 'application/pdf', size_bytes: file.size, original_name: filename,
  }).select('id').single();
  if (documentError || !document) {
    await admin.storage.from('candidate-private').remove([path]);
    return reply({ error: 'Document could not be recorded' }, 503);
  }
  const { data: evidenceId, error: evidenceError } = await caller.rpc('submit_candidate_evidence_v2', {
    p_application: applicationId, p_requirement: requirementId, p_text: description || null,
    p_url: link || null, p_document: document.id,
  });
  if (evidenceError || !evidenceId) {
    await admin.from('candidate_documents').delete().eq('id', document.id);
    await admin.storage.from('candidate-private').remove([path]);
    return reply({ error: evidenceError?.message ?? 'Evidence could not be submitted' }, 400);
  }
  return reply({ evidenceId });
});
