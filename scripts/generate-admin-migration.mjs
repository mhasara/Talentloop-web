import { readFileSync, writeFileSync } from 'node:fs';
const schemas = JSON.parse(readFileSync(new URL('../src/lib/admin-schemas.json', import.meta.url), 'utf8').replace(/^\uFEFF/,''));
const seed = schemas.map(schema => `('${schema.kind}', '${JSON.stringify(schema).replaceAll("'", "''")}'::jsonb)`).join(',\n');
const header = `-- Shared UI/server form contracts; changes are migration controlled.\ncreate table public.admin_form_schemas(kind text primary key, definition jsonb not null);\nalter table public.admin_form_schemas enable row level security;\nrevoke all on public.admin_form_schemas from anon,authenticated;\ngrant select on public.admin_form_schemas to authenticated;\ncreate policy "admin reads form schemas" on public.admin_form_schemas for select to authenticated using (public.current_staff_role()='SUPER_ADMIN');\ninsert into public.admin_form_schemas values\n${seed};\n`;
writeFileSync(new URL('../supabase/migrations/202609140002_admin_workspace.sql', import.meta.url), header + readFileSync(new URL('./admin-workspace-body.sql', import.meta.url),'utf8').replace(/^\uFEFF/,''));

