import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const intents = ['HEAR_SLOTS','REQUEST_SLOT','CONFIRM_BOOKING','DECLINE_INTERVIEW','NO_SLOTS_WORK','REQUEST_HUMAN','REPEAT','UNKNOWN'] as const;

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('{}', { status: 405 });
  const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('GROQ_API_KEY');
  const webhook = request.headers.get('x-voice-webhook-token');
  if (!secret || !url || !key || !webhook || webhook !== Deno.env.get('VOICE_WEBHOOK_TOKEN'))
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });

  const body = await request.json();
  if (typeof body?.attemptId !== 'string' || typeof body?.utterance !== 'string' || body.utterance.length > 1000)
    return new Response(JSON.stringify({ error: 'Invalid request' }), { status: 400 });
  const admin = createClient(url, secret, { auth: { persistSession: false } });
  const { data: attempt } = await admin.from('voice_contact_attempts')
    .select('id,scheduling_request_id,consent_verified,status').eq('id', body.attemptId).maybeSingle();
  if (!attempt?.consent_verified || !['STARTED','QUEUED'].includes(attempt.status))
    return new Response(JSON.stringify({ error: 'Inactive call' }), { status: 409 });

  const { data: slots } = await admin.from('interview_slots').select('id,start_at')
    .eq('scheduling_request_id', attempt.scheduling_request_id).eq('status', 'AVAILABLE');
  const provider = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: Deno.env.get('GROQ_MODEL') ?? 'openai/gpt-oss-20b', temperature: 0,
      messages: [
        { role: 'system', content: 'Extract only interview scheduling intent. Never evaluate the candidate. Choose slotId only from supplied slots; otherwise null.' },
        { role: 'user', content: JSON.stringify({ utterance: body.utterance, requestedSlotId: body.requestedSlotId ?? null, slots }) },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'scheduling_intent', strict: true,
        schema: { type: 'object', additionalProperties: false, required: ['intent','slotId'], properties: {
          intent: { type: 'string', enum: intents }, slotId: { type: ['string','null'] },
        } } } },
    }),
  });
  if (!provider.ok) return new Response(JSON.stringify({ error: 'Intent service unavailable' }), { status: 502 });
  const parsed = JSON.parse((await provider.json()).choices?.[0]?.message?.content ?? '{}');
  if (!intents.includes(parsed.intent) || (parsed.slotId !== null && !slots?.some(slot => slot.id === parsed.slotId)))
    return new Response(JSON.stringify({ error: 'Invalid intent' }), { status: 422 });

  if (body.confirmed === true && parsed.intent === 'CONFIRM_BOOKING' && parsed.slotId) {
    const booked = await admin.rpc('book_interview_slot', { p_slot: parsed.slotId, p_source: 'VOICE' });
    if (booked.error) return new Response(JSON.stringify({ error: 'That time is no longer available' }), { status: 409 });
    await admin.from('voice_contact_attempts').update({ status: 'COMPLETED', outcome: 'BOOKED', ended_at: new Date().toISOString() }).eq('id', attempt.id);
  }
  if (['DECLINE_INTERVIEW','NO_SLOTS_WORK','REQUEST_HUMAN'].includes(parsed.intent)) {
    const action = parsed.intent === 'DECLINE_INTERVIEW' ? 'DECLINE' : parsed.intent;
    await admin.rpc('respond_to_interview_invitation', { p_request: attempt.scheduling_request_id, p_action: action, p_reason: null, p_preference: null });
    const outcome = parsed.intent === 'DECLINE_INTERVIEW' ? 'DECLINED' : parsed.intent === 'NO_SLOTS_WORK' ? 'NO_SLOTS_WORK' : 'REQUESTED_HUMAN';
    await admin.from('voice_contact_attempts').update({ status: 'COMPLETED', outcome, ended_at: new Date().toISOString() }).eq('id', attempt.id);
  }
  return new Response(JSON.stringify(parsed), { headers: { 'Content-Type': 'application/json' } });
});
