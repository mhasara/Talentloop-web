import { assert, assertEquals } from 'jsr:@std/assert@1';

let handler: (request: Request) => Promise<Response>;
const serve = Deno.serve;
Deno.serve = ((fn: typeof handler) => { handler = fn; return {}; }) as typeof Deno.serve;
for (const [key, value] of Object.entries({ SUPABASE_URL: 'https://match-test.invalid', SUPABASE_ANON_KEY: 'test-anon', SUPABASE_SERVICE_ROLE_KEY: 'test-service', GROQ_API_KEY: 'test-groq', GROQ_MODEL: 'openai/gpt-oss-20b' })) Deno.env.set(key, value);
await import('../supabase/functions/candidate-match-agent/index.ts');
Deno.serve = serve;

Deno.test('comparison output budget, rendering contract and actionable failure messages', async () => {
  const originalFetch = fetch, originalLog = console.error;
  const logs: string[] = [];
  console.error = value => logs.push(String(value));
  let mode = 'success', providerCalls = 0, saves = 0, audits = 0;
  const id = '00000000-0000-4000-8000-000000000001';
  const evidence = 'Synthetic candidate built a React application using TypeScript and PostgreSQL, wrote tests and worked with Git.';
  const result = { summary: 'Evidence supports several technical requirements.', matched_criteria: [{ criterion: 'React', evidence: 'built a React application' }], missing_or_unverified: [{ criterion: 'Team communication', reason: 'Not demonstrated in the supplied text.' }], interview_questions: ['How did you test the application?'], limitations: ['Only the supplied evidence was reviewed.'], human_review_required: true };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    const name = url.pathname.split('/').pop();
    if (name === 'user') return json({ id, email: 'hr@test.invalid', aud: 'authenticated' });
    if (name === 'has_permission') return json(mode !== 'unauthorized');
    if (name === 'applications') return json({ id, assigned_recruiter_id: null, vacancies: { title: 'Software Engineering Intern', description: 'Develop web features.', requirements: ['React'], required_skills: ['React'] } });
    if (name === 'application_ai_findings') {
      if (init?.method === 'HEAD') return mode === 'history-error' ? json({ code: '42501' }, 403) : new Response(null, { headers: { 'Content-Range': '0-0/0' } });
      saves++;return mode === 'save-error' ? json({ code: '42501' }, 403) : new Response(null, { status: 201 });
    }
    if (name === 'audit_logs') { audits++;return new Response(null, { status: 201 }); }
    if (url.hostname === 'api.groq.com') {
      providerCalls++;
      const request = JSON.parse(String(init?.body));
      assertEquals(request.max_completion_tokens,6000);
      assertEquals(request.reasoning_effort,'low');
      assertEquals(request.response_format.json_schema.strict,true);
      assert(init?.signal);
      if (mode === 'timeout') throw new DOMException('timed out','TimeoutError');
      if (mode === 'rate-limit') return json({error:{code:'rate_limit_exceeded',message:'private provider error containing CV data'}},429);
      if (mode === 'truncated') return json({error:{code:'json_validate_failed',failed_generation:evidence}},400);
      if(mode === 'extra-questions') return json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({...result,matched_criteria:Array.from({length:14},()=>result.matched_criteria[0]),interview_questions:Array.from({length:13},(_,i)=>'Question '+i)})}}]});
      return json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(mode === 'invalid-result' ? {...result,matched_criteria:[{criterion:'React'}]} : result)}}]});
    }
    throw new Error('Unexpected request: '+url.pathname);
  }) as typeof fetch;
  const invoke = () => handler(new Request('https://edge.test/candidate-match-agent',{method:'POST',headers:{Authorization:'Bearer fake-token','Content-Type':'application/json'},body:JSON.stringify({applicationId:id,evidence})}));
  try {
    let response=await invoke();assertEquals(response.status,200);assertEquals((await response.json()).result,result);assertEquals(saves,1);assertEquals(audits,1);
    mode='extra-questions';response=await invoke();assertEquals(response.status,200);const expanded=(await response.json()).result;assertEquals(expanded.matched_criteria.length,14);assertEquals(expanded.interview_questions.length,8);
    for (const [next,status,phrase] of [['rate-limit',429,'usage limit'],['truncated',502,'could not finish'],['invalid-result',502,'incomplete comparison'],['timeout',504,'took too long'],['save-error',503,'could not be saved'],['history-error',503,'history is unavailable'],['unauthorized',403,'access required']] as const) {
      mode=next;response=await invoke();assertEquals(response.status,status,next);assert((await response.json()).error.includes(phrase),next);
    }
    assert(providerCalls > 0);assertEquals(audits,2);
    assert(!logs.join(' ').includes(evidence));assert(!logs.join(' ').includes('private provider error'));
  } finally { globalThis.fetch=originalFetch;console.error=originalLog; }
});
