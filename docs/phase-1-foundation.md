# Phase 1 — Identity, authorization and audit foundation

## Scope delivered

- Supabase staff authentication remains the identity boundary.
- Normalized `roles`, `permissions`, `user_roles`, and `role_permissions` tables.
- Typed departments with optional staff department assignment.
- Backfill from the legacy `staff_profiles.role` value.
- Automatic synchronization when the legacy primary role changes.
- Database authorization helpers: `has_role`, `has_permission`, and `current_user_access`.
- Permission-protected React routes and navigation.
- Permission checks shared by privileged Edge Functions.
- Extended append-only audit records with actor type, agent slot, before/after values, and request correlation.
- Strict TypeScript enabled for the frontend.

## Compatibility decision

`staff_profiles.role` remains the primary role during the migration period. Existing RPCs and pages still depend on it. New authorization code must use permissions. A later domain migration can remove the compatibility column only after every legacy RPC, RLS policy, and admin form has moved to `user_roles`.

The migration is additive and does not delete existing roles, profiles, audit records, configuration, or recruitment data.

The frontend temporarily falls back to the legacy active profile and its single workspace permission when the remote API reports that `current_user_access()` is missing. This keeps existing deployments usable, but it does not replace applying the migration before deploying permission-aware Edge Functions.

## Deployment order

1. Back up the database and apply `202609160001_phase1_foundation.sql`.
2. Verify all six roles, permission grants, user-role backfill, and the `current_user_access()` RPC.
3. Deploy the updated Edge Functions.
4. Deploy the frontend. The frontend depends on `current_user_access()` and must not be deployed before the migration.
5. Run the manual authorization checks below with one account for each role.

For rollback, restore the previous frontend and Edge Functions first. Do not drop the additive RBAC tables while deployed code or audit history may reference them.

## Environment variables

Frontend:

```text
VITE_SUPABASE_URL
VITE_SUPABASE_PUBLISHABLE_KEY
```

Edge Functions:

```text
SUPABASE_URL
SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
ALLOWED_ORIGIN
GROQ_API_KEY             # Existing AI functions only
GROQ_MODEL               # Transitional; move models into agent configuration in Phase 5
INVITATION_MODE          # Existing staff invitation behavior
PASSWORD_RESET_MODE      # `email` to send recovery mail; otherwise a one-time link is returned to the admin
RESEND_API_KEY           # Resend API key used by submit-application for candidate receipts
CANDIDATE_EMAIL_FROM     # Verified sender, for example `TalentLoop Careers <careers@example.com>`
PUBLIC_APP_URL            # Public frontend URL used in candidate receipt links, for example `https://careers.example.com`
```

`SUPABASE_SERVICE_ROLE_KEY` and provider credentials must never use a `VITE_` prefix.

## Automated verification

```text
npm run build
npm run lint
npm run test:phase1
```

The foundation test covers role backfill, permission boundaries, RLS visibility, the frontend access payload contract, primary-role synchronization, and audit immutability.

## Manual test procedure

1. Sign in as each human role and verify it reaches only its permitted workspace.
2. Paste an unauthorized workspace URL and verify redirection to `/access-denied`.
3. Suspend a test account and verify its next access refresh removes workspace access.
4. As a super administrator, open staff accounts and audit logs.
5. Confirm the super administrator cannot enter recruiter, interviewer, or offer-approval workspaces merely because it is an administrator.
6. Change a test user's primary role and verify its route access changes without recreating the account.
7. Query `user_roles` as the test user and verify only that user's assignments are visible; administrators with `admin.users.read` may see all assignments.
8. Attempt direct client inserts into roles, permissions, departments, and user-role tables and verify RLS/grants deny them.
9. Attempt to update or delete an audit record using a privileged SQL session and verify the append-only trigger rejects it.
10. Review the role-change audit entry and verify before/after values are present.

## Deferred by design

- Phase 2 will add the role/permission and department management UI and audited assignment RPCs.
- Existing HR/recruitment SQL functions retain their legacy role checks until their owning domain phase migrates them to granular permissions.
- Agent identities will reference `audit_logs.actor_agent_id` once the Phase 5 agent registry exists.
- Candidate access remains outside Supabase Auth and is implemented in Phase 4/6.
