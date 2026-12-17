import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const configuredOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? 'http://localhost:5173';
const localOrigin = /^http:\/\/(localhost|127\.0\.0\.1):5173$/.test(configuredOrigin);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async request => {
  const origin = request.headers.get('Origin');
  const headers = { 'Access-Control-Allow-Origin': localOrigin && /^http:\/\/(localhost|127\.0\.0\.1):517[34]$/.test(origin ?? '') ? origin! : configuredOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin',
    'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (request.method === 'OPTIONS') return new Response(null, { headers });
  if (request.method !== 'POST') return respond({ error: 'Method not allowed' }, 405);
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  if (!url || !anon || !service) return respond({ error: 'Document access unavailable' }, 503);
  if (!authorization?.startsWith('Bearer ')) return respond({ error: 'Sign in required' }, 401);
  const caller = createClient(url, anon, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: { user }, error: authError } = await caller.auth.getUser();
  if (authError || !user) return respond({ error: 'Sign in required' }, 401);
  let body: { documentId?: unknown };
  try { body = await request.json(); } catch { return respond({ error: 'Invalid request' }, 400); }
  const documentId = typeof body.documentId === 'string' ? body.documentId : '';
  if (!uuid.test(documentId)) return respond({ error: 'Valid document required' }, 400);
  // This query uses the caller's JWT. RLS grants only the linked candidate or
  // HR assigned to the document's application access to the metadata.
  const { data: document, error: documentError } = await caller.from('candidate_documents')
    .select('storage_path,application_id,mime_type').eq('id', documentId).maybeSingle();
  if (documentError || !document || !document.application_id || document.mime_type !== 'application/pdf')
    return respond({ error: 'Document not available to this account' }, 404);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await admin.storage.from('candidate-private').createSignedUrl(document.storage_path, 60);
  if (error || !data?.signedUrl) return respond({ error: 'Private document could not be opened' }, 503);
  return respond({ url: data.signedUrl, expires_in: 60 });
});
