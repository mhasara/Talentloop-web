import { assertEquals } from 'jsr:@std/assert@1';

let handler:(request:Request)=>Promise<Response>;
const serve=Deno.serve;
Deno.serve=((fn:typeof handler)=>{handler=fn;return {};}) as typeof Deno.serve;
for(const [name,value] of Object.entries({SUPABASE_URL:'https://candidate-test.invalid',SUPABASE_ANON_KEY:'test-anon',SUPABASE_SERVICE_ROLE_KEY:'test-service'}))Deno.env.set(name,value);
await import('../supabase/functions/candidate-library-document-access/index.ts');
Deno.serve=serve;
const id='22222222-2222-4222-8222-222222222222';

Deno.test('private library file denies unsigned and unscoped requests before signing',async()=>{
  const original=globalThis.fetch;let signed=0;
  globalThis.fetch=(async(input:RequestInfo|URL)=>{
    const url=new URL(input instanceof Request?input.url:input.toString());
    if(url.pathname.includes('/storage/v1/')){signed++;throw new Error('Signing must not happen');}
    if(url.pathname==='/auth/v1/user')return Response.json({id:'33333333-3333-4333-8333-333333333333',aud:'authenticated'});
    if(url.pathname==='/rest/v1/candidate_evidence_library')return Response.json({candidate_id:'44444444-4444-4444-8444-444444444444',document_id:'55555555-5555-4555-8555-555555555555'});
    if(url.pathname==='/rest/v1/candidates')return Response.json(null);
    throw new Error(`Unexpected request ${url.pathname}`);
  }) as typeof fetch;
  try{
    const body=JSON.stringify({libraryId:id});
    assertEquals((await handler(new Request('https://edge.test/library',{method:'POST',body}))).status,401);
    assertEquals((await handler(new Request('https://edge.test/library',{method:'POST',body,headers:{Authorization:'Bearer outsider','Content-Type':'application/json'}}))).status,404);
    assertEquals(signed,0);
  }finally{globalThis.fetch=original;}
});
