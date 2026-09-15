# Recruitment System — Administration

React + TypeScript + Vite is the staff interface. Supabase Auth verifies identity; the active `staff_profiles` row determines the role. Users see Admin, HR, Recruiter, Hiring Manager, Interviewer and Employee. The stable database values for the first two are `SUPER_ADMIN` and `HR_MANAGER`; the UI intentionally labels and routes them as Admin (`/admin`) and HR (`/hr`). Candidates are public actors without staff Auth accounts.

## Admin and HR separation

- **Admin** owns system configuration, users, roles, access, audit, integrations, retention controls and operational administration.
- **HR** owns workforce requests, explainable BUILD/MOVE/HIRE review, hiring approvals, skill gaps, internal mobility, onboarding, compliance and recruitment performance.
- Both use the shared `/login` page with a company email. Supabase verifies identity, then the active profile role selects `/admin` or `/hr`.
- HR cannot access Admin routes or account/configuration mutations. Admin does not receive HR employment-decision authority merely because it administers the system.

## Implemented admin scope

- `/admin`: live account and configuration counts, setup actions and recent audit activity.
- `/admin/users`: secure invitations, role assignment, activation/suspension, name search, role/status filters and pagination.
- `/admin/departments`: create, edit, search, archive and restore department directory entries.
- `/admin/workflows`: ordered recruitment stages with validated deadlines; templates only.
- `/admin/automation`: Trigger → Condition → Action policy configuration. Only reminders, tasks and HR escalation are permitted.
- `/admin/retention`: record-domain review periods, with no automatic deletion.
- `/admin/agents`: supported assistance policies with compulsory human review; no provider execution.
- `/admin/audit-logs`: immutable account/configuration history with action filtering and pagination.

Only active Admin accounts (stored internally as `SUPER_ADMIN`) can access these admin modules. Other roles retain separate workspaces. Employee invitations and transitions into EMPLOYEE are blocked until a verified hiring handoff exists. Existing employee identities and activation/suspension remain supported.

This is an incremental platform build, not the completed recruitment platform. The first HR AI capability-request workflow is implemented locally; vacancy execution, candidate intake, employee matching, onboarding execution, scheduled automation, retention enforcement and hiring analytics remain incomplete. AI recommendations do not make employment decisions.

## Architecture and exact files

- `src/App.tsx`: protected routes, including the five configuration workspaces.
- `src/components/auth/AuthContext.tsx`: session and active profile refresh.
- `src/components/layout/DashboardLayout.tsx`: role-aware navigation and responsive staff shell.
- `src/lib/admin.ts`: typed configuration records, module metadata and mutation RPC adapter.
- `src/pages/admin/AdminDashboardPage.tsx`: live overview and action links.
- `src/pages/admin/StaffAccountsPage.tsx`: account administration through the Edge Function.
- `src/pages/admin/ConfigurationPage.tsx`: validated forms, remote search/pagination, archive/restore and edit conflict handling.
- `src/pages/admin/AuditLogsPage.tsx`: filtered, paginated audit history.
- `src/index.css`: responsive administration styles and keyboard focus states.
- `src/pages/hr/HRDashboardPage.tsx`: dedicated task-oriented HR workspace, separate from system administration.
- `src/pages/hr/HRAICapabilityPage.tsx`: HR capability form, explainable AI result and mandatory human-decision form.
- `src/pages/hr/HRCapabilitiesPage.tsx`: live HR work queue with status filters, skill context, recommendation summaries and retry actions.
- `src/pages/hr/HROperationsPages.tsx`: policy register, approval queue, pipeline health, analytics and aggregate-only AI briefing workspaces.
- `supabase/functions/hr-insights-agent/index.ts`: produces structured HR operational insights from aggregate counts only.
- `supabase/migrations/202609150002_hr_operations.sql`: HR policies, approvals, recruiter-owned pipeline cases, reporting RPC, insight runs, RLS and audit controls.
- `tests/hr-operations.mjs`: policy ownership, decision separation, recruiter pipeline ownership, SLA reporting and audit tests.
- `supabase/functions/hr-capability-agent/index.ts`: authenticates active HR, rate-limits through PostgreSQL, sends de-identified capability data to Groq and validates strict JSON.
- `supabase/migrations/202609150001_hr_capability_ai.sql`: capability requirements, skills, AI runs, decisions, RLS, secured RPCs and audit trail.
- `tests/hr-capability-ai.mjs`: HR authorization, validation, RLS, rate limit, result contract and human-decision tests.
- `supabase/functions/manage-staff-user/index.ts`: verifies Auth identity and active Admin role before invoking the Admin API or staff-update RPC.
- `supabase/migrations/202609140001_admin_configuration.sql`: configuration table, indexes, RLS, validated mutation RPC, transactional auditing and employee-provisioning guard.
- `tests/admin-security.mjs`: account permissions and transactional audit checks.
- `tests/admin-configuration.mjs`: configuration authorization, validation, edit conflicts, archive/restore and audit rollback checks.

`admin_configuration` stores versioned setup records (UUID, kind, name, description, validated settings, archive state, creator and timestamps). Its JSON settings are strictly validated by kind and reject unknown properties. Department entries currently form a setup directory; future employee/vacancy relations need domain tables and foreign keys. Workflow stages are versioned template settings, not application stage-history records.

## Security model

The browser reads through Supabase RLS using its public key and staff session. It cannot directly insert, update or delete configuration, profiles or audit rows. The configuration RPC derives the actor from `auth.uid()`, rechecks active Admin authorization, validates inputs, rejects stale versions and records the change and audit event in one transaction. It serializes against account suspension/demotion. All SECURITY DEFINER functions use an empty search path and qualified relations.

Account administration remains in the Edge Function with the service-role key confined to the server. Self-demotion and self-suspension are prohibited. Invitations contain setup links, never plaintext passwords. A failed profile insert attempts cleanup of the newly created Auth identity; Auth and PostgreSQL cannot share a transaction, and email delivery cannot be rolled back. Failed cleanup needs operational follow-up. Login events and denied operations are not currently copied into the application audit table.

Configuration descriptions must not contain credentials. Store provider credentials using Supabase Edge Function secrets. There is no browser form for entering integration secrets.

See [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security) and [Admin invitations](https://supabase.com/docs/reference/javascript/auth-admin-inviteuserbyemail).

## Environment

Frontend `talentloop-web/.env`:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key
```

No new frontend environment variables are required. Never add a service-role key to a VITE variable.

Edge Function secrets:

```env
ALLOWED_ORIGIN=http://localhost:5173
INVITATION_MODE=email
GROQ_API_KEY=your-groq-api-key
GROQ_MODEL=openai/gpt-oss-20b
```

Set ALLOWED_ORIGIN to the exact deployed frontend origin in production. INVITATION_MODE can be `email` or `link` (the current default). Supabase supplies SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY server-side. Use custom SMTP before relying on production invitation delivery.

Keep `GROQ_API_KEY` only in Supabase Edge Function secrets—never in `.env`, a `VITE_` variable, source control or the browser. HR should enter business capability information only, without candidate/employee names or sensitive personal data. The configured model must support Groq strict structured outputs.

In Supabase Authentication URL Configuration, allow the frontend callback `/auth/callback?next=/set-password`. Password resets use the same setup callback. Disable public staff signup in Supabase Auth settings; staff accounts are invited by the administrator.

## Managing Supabase

Work from `C:\Users\DELL\Desktop\Recruitment System\talentloop-web`:

```powershell
npx supabase migration list --linked
npx supabase db push --linked --dry-run
npx supabase db push --linked
npx supabase functions deploy manage-staff-user --use-api
npx supabase functions deploy hr-capability-agent --use-api
npm run dev
```

Use migrations for schema changes, Authentication for invitation/SMTP/redirect settings, Edge Functions for server deployments/secrets/logs, and the SQL editor for authorized operational diagnostics. Manage ordinary staff and configuration through `/admin` so permission checks and audit events run consistently.

The existing linked project already contained the three original migrations. The 202609140001 migration is additive; existing accounts and audits are preserved. Do not replay old migrations manually over existing tables.

On 2026-09-14, migration `202609140001` was applied to the existing linked project and `manage-staff-user` was redeployed. Hosted anonymous probes confirmed that configuration reads, configuration RPC mutations and staff-function calls are rejected. No test invitations were sent to hosted accounts.

For a fresh installation, apply `202609100001_staff_auth.sql`, create the first Auth identity via the Supabase dashboard and insert its initial `HR` bootstrap profile using trusted SQL, then apply the remaining migrations in order. The role migration converts that bootstrap identity to the internal `SUPER_ADMIN` value displayed as Admin, and creates the separate internal `HR_MANAGER` value displayed as HR. Subsequent invitations require Admin authorization; the audit trigger intentionally prevents unauthenticated bootstrap writes. An automated fresh-project bootstrap command is not provided.

## Verification

```powershell
npm install
npm run test:admin
npm run test:hr-ai
npm run test:hr
npm run lint
npm run build
npm run dev
```

The PGlite tests use an isolated PostgreSQL-compatible database and synthetic identities; they do not call Groq, send email or mutate hosted accounts. They verify migration compatibility, RLS, RPC grants, stale-version rejection, invalid data, rate limiting, AI result validation, human decision controls and audit rollback.

Interactive acceptance steps:

1. Sign in as Admin and open every admin navigation item.
2. Create a department, edit it, archive and restore it; search for it and inspect the audit details.
3. Open the same record in two tabs. Save one edit; verify the second stale save is rejected. Refresh the directory and reopen the record before retrying.
4. Create a workflow with two or more unique stages and deadlines; prepare an automation rule and a retention policy. Confirm the screens state that execution is not connected.
5. Invite a test recruiter, complete setup, then suspend/reactivate that test account. Verify corresponding audit events. Do not change your own role/status.
6. Sign in with a non-admin account; verify admin routes redirect and direct configuration RPCs fail.
7. Test mobile navigation, sign-out, keyboard focus and form errors.

Email delivery, authenticated browser acceptance and external integrations require interactive verification; database tests and production builds do not establish those behaviors.
