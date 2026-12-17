import { assertEquals } from 'jsr:@std/assert@1';

let handler:(request:Request)=>Promise<Response>;
const serve=Deno.serve;
Deno.serve=((fn:typeof handler)=>{handler=fn;return {};}) as typeof Deno.serve;
for(const [name,value] of Object.entries({SUPABASE_URL:'https://candidate-test.invalid',SUPABASE_ANON_KEY:'test-anon',SUPABASE_SERVICE_ROLE_KEY:'test-service',GROQ_API_KEY:'test-groq'}))Deno.env.set(name,value);
await import('../supabase/functions/find-hidden-capabilities/index.ts');
Deno.serve=serve;
const app='22222222-2222-4222-8222-222222222222';
const candidate='33333333-3333-4333-8333-333333333333';
const request=()=>new Request('https://edge.test/find-hidden-capabilities',{method:'POST',headers:{Authorization:'Bearer candidate-token','Content-Type':'application/json'},body:JSON.stringify({applicationId:app})});

Deno.test('hidden capability scan denies unowned application before provider',async()=>{
  const original=globalThis.fetch;let providerCalls=0;
  globalThis.fetch=(async(input:RequestInfo|URL)=>{
    const url=new URL(input instanceof Request?input.url:input.toString());
    if(url.hostname==='api.groq.com'){providerCalls++;throw new Error('Provider must not be called');}
    if(url.pathname==='/auth/v1/user')return Response.json({id:candidate,email_confirmed_at:'2026-01-01T00:00:00Z'});
    if(url.pathname==='/rest/v1/candidates')return Response.json({id:candidate});
    if(url.pathname==='/rest/v1/applications')return Response.json(null);
    throw new Error(`Unexpected request ${url.pathname}`);
  }) as typeof fetch;
  try{assertEquals((await handler(request())).status,404);assertEquals(providerCalls,0);}finally{globalThis.fetch=original;}
});

Deno.test('hidden capability scan rejects unsupported source ID',async()=>{
  const original=globalThis.fetch;let inserted=0;
  globalThis.fetch=(async(input:RequestInfo|URL)=>{
    const url=new URL(input instanceof Request?input.url:input.toString());
    if(url.hostname==='api.groq.com')return Response.json({choices:[{message:{content:JSON.stringify({suggestions:[{capability:'Backend APIs',rationale:'The candidate designed APIs in a project.',source_id:'not-a-source'}]})}}]});
    if(url.pathname==='/auth/v1/user')return Response.json({id:candidate,email_confirmed_at:'2026-01-01T00:00:00Z'});
    if(url.pathname==='/rest/v1/candidates')return Response.json({id:candidate});
    if(url.pathname==='/rest/v1/applications')return Response.json({id:app});
    if(url.pathname==='/rest/v1/rpc/begin_candidate_assistant_run')return Response.json('44444444-4444-4444-8444-444444444444');
    if(url.pathname==='/rest/v1/candidate_evidence_library')return Response.json([{id:'55555555-5555-4555-8555-555555555555',title:'Booking API',description:'Designed and tested a booking API.',evidence_type:'PROJECT',related_capabilities:[]}]);
    if(url.pathname==='/rest/v1/job_requirements')return Response.json([]);
    if(url.pathname==='/rest/v1/candidate_capability_suggestions'){inserted++;return Response.json([]);}
    throw new Error(`Unexpected request ${url.pathname}`);
  }) as typeof fetch;
  try{assertEquals((await handler(request())).status,502);assertEquals(inserted,0);}finally{globalThis.fetch=original;}
});
