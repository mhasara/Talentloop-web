import { assertEquals } from 'jsr:@std/assert@1';

let handler:(request:Request)=>Promise<Response>;
const serve=Deno.serve;
Deno.serve=((fn:typeof handler)=>{handler=fn;return {};}) as typeof Deno.serve;
for(const [name,value] of Object.entries({SUPABASE_URL:'https://candidate-test.invalid',SUPABASE_ANON_KEY:'test-anon',SUPABASE_SERVICE_ROLE_KEY:'test-service',GROQ_API_KEY:'test-groq'}))Deno.env.set(name,value);
await import('../supabase/functions/generate-candidate-growth-report/index.ts');
Deno.serve=serve;
const app='22222222-2222-4222-8222-222222222222';
const candidate='33333333-3333-4333-8333-333333333333';
const request=()=>new Request('https://edge.test/growth',{method:'POST',headers:{Authorization:'Bearer candidate-token','Content-Type':'application/json'},body:JSON.stringify({applicationId:app})});

Deno.test('growth explanation requires owned rejected application',async()=>{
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

Deno.test('growth explanation rejects invented requirement IDs',async()=>{
  const original=globalThis.fetch;let saved=0;
  globalThis.fetch=(async(input:RequestInfo|URL)=>{
    const url=new URL(input instanceof Request?input.url:input.toString());
    if(url.hostname==='api.groq.com')return Response.json({choices:[{message:{content:JSON.stringify({demonstrated:[{requirement_id:'invented',text:'The candidate clearly demonstrated API design.'}],less_evidenced:[],next_steps:[]})}}]});
    if(url.pathname==='/auth/v1/user')return Response.json({id:candidate,email_confirmed_at:'2026-01-01T00:00:00Z'});
    if(url.pathname==='/rest/v1/candidates')return Response.json({id:candidate});
    if(url.pathname==='/rest/v1/applications')return Response.json({id:app,stage:'REJECTED'});
    if(url.pathname==='/rest/v1/candidate_growth_reports'){if((input instanceof Request?input.method:'GET')==='PATCH')saved++;return Response.json({id:'44444444-4444-4444-8444-444444444444',demonstrated:[{requirement_id:'55555555-5555-4555-8555-555555555555',requirement:'API design',status:'SUPPORTED'}],less_evidenced:[],development_suggestions:[],ai_summary:null});}
    if(url.pathname==='/rest/v1/rpc/begin_candidate_assistant_run')return Response.json('66666666-6666-4666-8666-666666666666');
    throw new Error(`Unexpected request ${url.pathname}`);
  }) as typeof fetch;
  try{assertEquals((await handler(request())).status,502);assertEquals(saved,0);}finally{globalThis.fetch=original;}
});
