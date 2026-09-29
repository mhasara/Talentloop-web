import { PDFDocument, StandardFonts } from 'npm:pdf-lib@1.17.1';
import { assertEquals, assert } from 'jsr:@std/assert@1';

// Synthetic CV and intercepted HTTP only: no real candidate or provider request.
const pdf = await PDFDocument.create();
const page = pdf.addPage();
const font = await pdf.embedFont(StandardFonts.Helvetica);
[
  'Alex Example', 'alex@example.invalid', 'Phone: +94 77 123 4567',
  'BSc Software Engineering final year undergraduate.',
  'Built a React application with PostgreSQL and REST APIs.',
  'Technical skills include Git, SQL, TypeScript and automated testing.',
].forEach((line, index) => page.drawText(line, { x: 40, y: 740 - index * 24, font, size: 12 }));
const pdfBytes = await pdf.save();
let handle: (request: Request) => Promise<Response>;
const serve = Deno.serve;
// Capture the production handler without opening a listener.
Deno.serve = ((handler: typeof handle) => { handle = handler; return {}; }) as typeof Deno.serve;
for (const [key, value] of Object.entries({ SUPABASE_URL: 'https://cv-test.invalid', SUPABASE_ANON_KEY: 'test-anon', SUPABASE_SERVICE_ROLE_KEY: 'test-service', GROQ_API_KEY: 'test-groq', ALLOWED_ORIGIN: 'http://localhost:5173' })) Deno.env.set(key, value);
await import('../supabase/functions/suggest-cv-details/index.ts');
Deno.serve = serve;

Deno.test('CV suggestion handler: private PDF to reviewed excerpts, guarded failures', async () => {
  let mode = 'success';
  let providerCalls = 0;
  let storageCalls = 0;
  let lastOutcome: boolean | null = null;
  const originalFetch = globalThis.fetch;
  const application = '00000000-0000-4000-8000-000000000001';
  const document = '00000000-0000-4000-8000-000000000002';
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const name = url.pathname.split('/').pop();
    if (url.pathname === '/auth/v1/user') return json({ id: application, email: 'hr@test.invalid', aud: 'authenticated' });
    if (name === 'current_staff_role') return json(mode === 'unauthorized' ? 'RECRUITER' : 'HR_MANAGER');
    if (name === 'applications') return json({ id: application, candidate_id: application, stage: 'APPLIED' });
    if (name === 'candidates') return json({ full_name: 'Alex Example', email: 'alex@example.invalid', phone: '+94 77 123 4567', privacy_status: mode === 'restricted' ? 'RESTRICTED' : 'ACTIVE' });
    if (name === 'candidate_documents') return json(mode === 'missing' ? null : { id: document, storage_path: 'applications/test/cv.pdf', size_bytes: pdfBytes.length, mime_type: 'application/pdf' });
    if (name === 'begin_cv_suggestion') return mode === 'rate' ? json({ code: 'P0001', message: 'limit' }, 400) : json(application);
    if (name === 'finish_cv_suggestion') { lastOutcome = JSON.parse(String(init?.body)).p_success; return json(null); }
    if (url.pathname.includes('/storage/v1/')) { storageCalls++; return new Response(new Uint8Array(mode === 'invalid-pdf' ? [1, 2, 3] : pdfBytes), { headers: { 'Content-Type': 'application/pdf' } }); }
    if (url.hostname === 'api.groq.com') {
      providerCalls++;
      const payload = JSON.parse(String(init?.body));
      const lines = JSON.parse(payload.messages[1].content).lines as { id: number; text: string }[];
      assert(!JSON.stringify(lines).match(/Alex|example.invalid|123 4567/));
      assert(lines.some(line => line.text.includes('React')));
      if (mode === 'provider-failure') return json({ error: 'unavailable' }, 503);
      return json({ choices: [{ message: { content: JSON.stringify({ Education: [0], Experience: [], Skills: [2], Projects: [mode === 'hallucination' ? 9999 : 1] }) } }] });
    }
    throw new Error('Unexpected request: ' + url.pathname);
  }) as typeof fetch;
  const invoke = (token = true, origin = 'http://127.0.0.1:5173', body = JSON.stringify({ applicationId: application })) => handle(new Request('https://edge.test/suggest-cv-details', {
    method: 'POST', headers: { ...(token ? { Authorization: 'Bearer test-token' } : {}), Origin: origin, 'Content-Type': 'application/json' }, body,
  }));
  try {
    let response = await invoke(); assertEquals(response.status, 200);
    const result = await response.json(); assert(result.evidence.includes('React')); assertEquals(result.human_review_required, true); assertEquals(lastOutcome, true);
    const successfulCalls = providerCalls;
    assertEquals((await invoke(false)).status, 401);
    assertEquals((await invoke(true, 'https://untrusted.example')).status, 403);
    assertEquals((await invoke(true, 'http://localhost:5173', 'x'.repeat(1100))).status, 413);
    assertEquals((await invoke(true, 'http://localhost:5173', 'null')).status, 400);
    for (const [nextMode, status] of [['unauthorized',403],['restricted',404],['missing',404],['rate',429],['invalid-pdf',422]] as const) {
      mode=nextMode;response=await invoke();assertEquals(response.status,status,nextMode);
    }
    assertEquals(providerCalls, successfulCalls);
    for (const [nextMode,status] of [['provider-failure',502],['hallucination',422]] as const) {
      mode=nextMode;response=await invoke();assertEquals(response.status,status,nextMode);assertEquals(lastOutcome,false);
    }
    assert(storageCalls >= 1);
  } finally { globalThis.fetch = originalFetch; }
});
