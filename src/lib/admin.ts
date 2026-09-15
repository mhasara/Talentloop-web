import { formSchemas } from './admin-navigation';
import { supabase } from './supabase';

export type ConfigKind = 'department' | 'workflow' | 'automation' | 'retention' | 'agent' | 'interview' | 'status' | 'sla' | 'notification_template' | 'agent_runtime' | 'integration' | 'consent_policy' | 'system';
export type Configuration = {
  id: string; kind: ConfigKind; name: string; description: string;
  settings: Record<string, unknown>; archived: boolean; version: number; updated_at: string;
};
export const adminModules: { kind: ConfigKind; title: string; path: string; description: string }[] = [
  { kind: 'department', title: 'Departments', path: '/admin/departments', description: 'Maintain the organizational directory for workforce planning.' },
  { kind: 'workflow', title: 'Workflow templates', path: '/admin/workflows', description: 'Define ordered recruitment stages and their deadlines.' },
  { kind: 'automation', title: 'Automation policies', path: '/admin/automation', description: 'Prepare trigger, condition and action rules for reminders and escalations.' },
  { kind: 'retention', title: 'Retention policies', path: '/admin/retention', description: 'Document review periods for candidate, talent pool and audit records.' },
  { kind: 'agent', title: 'AI review policies', path: '/admin/agents', description: 'Define supported assistance tasks with mandatory human review.' },
];
adminModules.push(...formSchemas.map(schema => ({ ...schema, kind: schema.kind as ConfigKind })));
export async function saveConfiguration(record: {
  kind: ConfigKind; name: string; description: string; settings: Record<string, unknown>;
  id?: string; version?: number; archived?: boolean;
}) {
  const { error } = await supabase.rpc('save_admin_configuration', {
    p_kind: record.kind, p_name: record.name, p_description: record.description, p_settings: record.settings,
    p_id: record.id ?? null, p_version: record.version ?? null, p_archived: record.archived ?? false,
  });
  if (error) throw new Error(error.code === '23505' ? 'An active record with this name already exists.' : error.message);
}

