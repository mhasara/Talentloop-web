# Three-role security

## Architecture and files

Supabase Auth identifies each user. The database derives `ADMIN`, `HR`, or `CANDIDATE` from the authenticated user and persisted account records; browser-supplied role and ownership IDs are never authorities. Candidates use email sign-in links or email OTP if the Auth email template provides a code. A verified Auth email is linked to one candidate record by the `candidate-journey` Edge Function. HR access is limited to assigned vacancies through `vacancy_hr_managers`; administrators assign HR managers with an audited RPC.

The additive database changes are `supabase/migrations/202610060001_target_roles.sql` through `202610060006_scoped_hr_operations.sql`. They retain `profiles`, `candidates`, `vacancies`, `applications`, `candidate_documents`, `interviews`, `notifications`, `application_events`, and `audit_logs`. The new evidence entities and their audited actions live in migration `202610060003_evidence_access.sql`. Vacancy requirements are synchronized in `202610060004_requirement_backfill.sql`. RLS and security-definer RPCs restrict reads and writes by actor and ownership. Sensitive records have no permissive `USING (true)` policy.

`supabase/functions/candidate-journey/index.ts` validates the Auth token and verified email before linking and returning applications. `candidate-document-access/index.ts` checks document metadata using the caller JWT and issues a 60-second private Storage URL. `evidence-ai/index.ts` verifies assigned HR access before privileged analysis. `src/features/careers/CandidateEmailAccessForm.tsx` starts candidate sign-in; candidate and HR evidence workspaces call scoped RPCs. `supabase/config.toml` declares allowed local candidate dashboard redirects.

## Operations and configuration

The frontend needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Edge Functions use `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `ALLOWED_ORIGIN`. The service key stays server-side. Configure the production candidate dashboard URL in Supabase Auth additional redirect URLs before production deployment and set `ALLOWED_ORIGIN` to the production frontend origin. Keep `candidate-private` private; browser access to documents goes through the signed URL function after an RLS ownership check. Existing private bucket policies should be reviewed against the deployed project before enabling any direct Storage access.

## Verification

Run `npm run build` and `node tests/three-role-security.mjs`. The latter exercises cross-candidate and cross-HR denial, admin audit access, audited writes, and private Storage constraints in PGlite. The live anonymous `candidate-journey` request and legacy public journey RPC were also checked to reject unauthenticated access. A full candidate sign-in and document download still needs a real mailbox and candidate application in the deployed project.
