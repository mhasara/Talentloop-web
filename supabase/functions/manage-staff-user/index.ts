import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { hasPermission } from '../_shared/authorization.ts';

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

  if (!await hasPermission(userClient, 'admin.users.manage')) return response({ error: 'Administrator access required' }, 403);

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return response({ error: 'Invalid JSON' }, 400); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return response({ error: 'Invalid request' }, 400);
  const operation = body.operation;

  if (operation === 'invite') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const role = body.role;
    if (role === 'EMPLOYEE') return response({ error: 'Employee accounts require a verified hiring handoff, which is not available yet.' }, 400);
    if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254 || fullName.length > 120 || fullName.length < 2 || !['SUPER_ADMIN', 'HR_MANAGER', 'RECRUITER', 'HIRING_MANAGER', 'INTERVIEWER', 'EMPLOYEE'].includes(String(role))) return response({ error: 'Invalid staff details' }, 400);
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
    const invitationLink = invitationMode === 'link' && 'properties' in data
      ? data.properties?.action_link
      : undefined;
    return response({
      user: { id: data.user.id, email, fullName, role },
      delivery: invitationMode,
      invitationLink,
    }, 201);
  }

  if (operation === 'reset_password') {
    const userId = typeof body.userId === 'string' ? body.userId : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId) || userId === user.id) {
      return response({ error: 'Use Forgot password to reset your own account, or select another valid user.' }, 400);
    }
    const { data: target, error: targetError } = await admin.from('staff_profiles')
      .select('email,full_name').eq('user_id', userId).maybeSingle();
    if (targetError || !target) return response({ error: 'Staff account not found' }, 404);
    const { data: authTarget, error: authTargetError } = await admin.auth.admin.getUserById(userId);
    const targetEmail = authTarget.user?.email?.trim().toLowerCase();
    if (authTargetError || !targetEmail || targetEmail !== target.email) {
      return response({ error: 'The staff profile is not linked to a matching authentication account.' }, 409);
    }

    const configuredResetMode = Deno.env.get('PASSWORD_RESET_MODE');
    const delivery = configuredResetMode === 'email' ? 'email'
      : configuredResetMode === 'link' ? 'link'
      : Deno.env.get('INVITATION_MODE') === 'email' ? 'email' : 'link';
    const redirectTo = `${allowedOrigin}/auth/callback?next=/set-password`;
    const { error: requestAuditError } = await admin.from('audit_logs').insert({
      actor_user_id: user.id,
      action: 'PASSWORD_RESET_REQUESTED',
      entity_type: 'staff_profile',
      entity_id: userId,
      metadata: { delivery },
    });
    if (requestAuditError) return response({ error: 'Password reset could not be audited' }, 500);

    const reset = delivery === 'email'
      ? await admin.auth.resetPasswordForEmail(targetEmail, { redirectTo })
      : await admin.auth.admin.generateLink({ type: 'recovery', email: targetEmail, options: { redirectTo } });
    if (reset.error) {
      console.error('Password reset provider failure', { delivery, code: reset.error.code, status: reset.error.status, name: reset.error.name });
      await admin.from('audit_logs').insert({ actor_user_id: user.id, action: 'PASSWORD_RESET_FAILED', entity_type: 'staff_profile', entity_id: userId, metadata: { delivery, provider_code: reset.error.code ?? null } });
      return response({ error: 'Password reset could not be created. Try again later.' }, 502);
    }
    const { error: completionAuditError } = await admin.from('audit_logs').insert({
      actor_user_id: user.id,
      action: 'PASSWORD_RESET_CREATED',
      entity_type: 'staff_profile',
      entity_id: userId,
      metadata: { delivery },
    });
    if (completionAuditError) return response({ error: 'Reset was created, but its completion audit failed. Do not retry until logs are reviewed.' }, 500);
    const resetLink = delivery === 'link' && 'properties' in reset.data ? reset.data.properties?.action_link : undefined;
    return response({ delivery, resetLink, user: { id: userId, fullName: target.full_name } });
  }

  if (['deactivate', 'reactivate', 'assign_role'].includes(String(operation))) {
    const userId = typeof body.userId === 'string' ? body.userId : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId) || userId === user.id) return response({ error: 'You cannot change your own account or an invalid target' }, 400);
    const roles = ['SUPER_ADMIN', 'HR_MANAGER', 'RECRUITER', 'HIRING_MANAGER', 'INTERVIEWER', 'EMPLOYEE'];
    if (operation === 'assign_role' && body.role === 'EMPLOYEE') return response({ error: 'Employee accounts require a verified hiring handoff, which is not available yet.' }, 400);
    if (operation === 'assign_role' && !roles.includes(String(body.role))) return response({ error: 'Invalid role' }, 400);
    // Clear bans left by the previous HR implementation before restoring access.
    // If the RPC fails, the inactive profile still denies application access.
    if (operation === 'reactivate') {
      const { error: authError } = await admin.auth.admin.updateUserById(userId, { ban_duration: 'none' });
      if (authError) return response({ error: 'Authentication account could not be activated' }, 500);
    }
    // Profile status is authoritative: RLS checks it on every request, including
    // requests made with an access token issued before suspension.
    const { error } = await admin.rpc('admin_update_staff', {
      p_actor: user.id, p_target: userId, p_operation: operation,
      p_role: operation === 'assign_role' ? body.role : null,
    });
    if (error) return response({ error: error.message }, 400);
    return response({ success: true });
  }

  return response({ error: 'Unsupported operation' }, 400);
});
