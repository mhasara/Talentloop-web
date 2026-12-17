import { assertEquals } from 'jsr:@std/assert@1';

let handler: (request: Request) => Promise<Response>;
const serve = Deno.serve;
Deno.serve = ((fn: typeof handler) => { handler = fn; return {}; }) as typeof Deno.serve;
for (const [key,value] of Object.entries({SUPABASE_URL:'https://evidence-test.invalid',SUPABASE_ANON_KEY:'test-anon',SUPABASE_SERVICE_ROLE_KEY:'test-service',GROQ_API_KEY:'test-groq'})) Deno.env.set(key,value);
await import('../supabase/functions/evidence-ai/index.ts');
Deno.serve = serve;

Deno.test('evidence AI refuses unsigned and out-of-scope calls before Groq',async()=>{
  const original = globalThis.fetch;
  let providerCalls=0;
  globalThis.fetch = (async(input: RequestInfo|URL) => {
    const url=new URL(input instanceof Request?input.url:input.toString());
    if (url.hostname==='api.groq.com') {providerCalls++;throw new Error('Provider must not be called');}
    if (url.pathname==='/auth/v1/user') return Response.json({id:'11111111-1111-4111-8111-111111111111',email:'hr@example.invalid',aud:'authenticated'});
    if (url.pathname.endsWith('/rpc/can_review_application')) return Response.json(false);
    throw new Error(`Unexpected request ${url.pathname}`);
  }) as typeof fetch;
  const url='https://edge.test/evidence-ai';
  const body=JSON.stringify({applicationId:'22222222-2222-4222-8222-222222222222',service:'REQUIREMENT_EVALUATION'});
  try {
    assertEquals((await handler(new Request(url,{method:'POST',body}))).status,401);
    assertEquals((await handler(new Request(url,{method:'POST',headers:{Authorization:'Bearer user-token'},body}))).status,404);
    assertEquals(providerCalls,0);
  } finally {globalThis.fetch=original;}
});
