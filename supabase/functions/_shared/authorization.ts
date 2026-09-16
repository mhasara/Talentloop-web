type RpcResult = PromiseLike<{ data: unknown; error: unknown }>;
type RpcClient = { rpc: (name: string, args?: Record<string, unknown>) => RpcResult };

const legacyPermissionRoles: Record<string, string[]> = {
  'admin.workspace.access': ['SUPER_ADMIN'],
  'admin.users.manage': ['SUPER_ADMIN'],
  'hr.capabilities.manage': ['HR_MANAGER'],
  'hr.analytics.read': ['HR_MANAGER'],
  'applications.review.all': ['HR_MANAGER'],
  'applications.review.assigned': ['RECRUITER'],
};

export async function hasPermission(client: RpcClient, permission: string): Promise<boolean> {
  const { data, error } = await client.rpc('has_permission', { p_permission: permission });
  if (!error) return data === true;
  const errorCode = typeof error === 'object' && error && 'code' in error ? String(error.code) : '';
  if (errorCode !== 'PGRST202') return false;
  const legacyRoles = legacyPermissionRoles[permission] ?? [];
  if (legacyRoles.length === 0) return false;
  const legacy = await client.rpc('current_staff_role');
  return !legacy.error && typeof legacy.data === 'string' && legacyRoles.includes(legacy.data);
}

export async function hasAnyPermission(client: RpcClient, permissions: string[]): Promise<boolean> {
  const results = await Promise.all(permissions.map(permission => hasPermission(client, permission)));
  return results.some(Boolean);
}
