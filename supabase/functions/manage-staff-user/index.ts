import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const allowedOrigin = Deno.env.get('ALLOWED_ORIGIN') ?? 'http://localhost:5173';
const corsHeaders = { 'Access-Control-Allow-Origin': allowedOrigin, 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return response({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  if (!supabaseUrl || !anonKey || !serviceKey || !authorization) return response({ error: 'Unauthorized' }, 401);

  const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authorization } } });
  const admin = createClient(supabaseUrl, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) return response({ error: 'Unauthorized' }, 401);

  const { data: actor } = await admin.from('staff_profiles').select('role,is_active').eq('user_id', user.id).maybeSingle();
  if (!actor?.is_active || actor.role !== 'HR') return response({ error: 'HR access required' }, 403);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return response({ error: 'Invalid JSON' }, 400); }
  const operation = body.operation;

  if (operation === 'invite') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const role = body.role;
    if (!/^\S+@\S+\.\S+$/.test(email) || fullName.length < 2 || !['RECRUITER', 'EMPLOYEE'].includes(String(role))) return response({ error: 'Invalid staff details' }, 400);
    const redirectTo = `${allowedOrigin}/auth/callback?next=/set-password`;
    const invitationMode = Deno.env.get('INVITATION_MODE') === 'email' ? 'email' : 'link';
    const { data, error } = invitationMode === 'email'
      ? await admin.auth.admin.inviteUserByEmail(email, {
          data: { full_name: fullName },
          redirectTo,
        })
      : await admin.auth.admin.generateLink({
          type: 'invite',
          email,
          options: { data: { full_name: fullName }, redirectTo },
        });
    if (error || !data.user) return response({ error: error?.message ?? 'Invitation failed' }, 400);
    const { error: profileError } = await admin.from('staff_profiles').insert({ user_id: data.user.id, email, full_name: fullName, role, created_by: user.id });
    if (profileError) { await admin.auth.admin.deleteUser(data.user.id); return response({ error: 'Staff profile could not be created' }, 500); }
    await admin.from('audit_logs').insert({ actor_user_id: user.id, action: 'STAFF_INVITED', entity_type: 'staff_profile', entity_id: data.user.id, metadata: { role, delivery: invitationMode } });
    const invitationLink = invitationMode === 'link' && 'properties' in data
      ? data.properties?.action_link
      : undefined;
    return response({
      user: { id: data.user.id, email, fullName, role },
      delivery: invitationMode,
      invitationLink,
    }, 201);
  }

  if (operation === 'deactivate' || operation === 'reactivate') {
    const userId = typeof body.userId === 'string' ? body.userId : '';
    if (!userId || userId === user.id) return response({ error: 'Invalid account target' }, 400);
    const active = operation === 'reactivate';
    const { data: target } = await admin.from('staff_profiles').select('role').eq('user_id', userId).maybeSingle();
    if (!target || target.role === 'HR') return response({ error: 'This account cannot be changed here' }, 400);
    const { error: authError } = await admin.auth.admin.updateUserById(userId, { ban_duration: active ? 'none' : '876000h' });
    if (authError) return response({ error: 'Authentication account update failed' }, 500);
    const { error: profileError } = await admin.from('staff_profiles').update({ is_active: active, updated_at: new Date().toISOString() }).eq('user_id', userId);
    if (profileError) return response({ error: 'Staff profile update failed' }, 500);
    await admin.from('audit_logs').insert({ actor_user_id: user.id, action: active ? 'STAFF_REACTIVATED' : 'STAFF_DEACTIVATED', entity_type: 'staff_profile', entity_id: userId });
    return response({ success: true });
  }

  return response({ error: 'Unsupported operation' }, 400);
});
