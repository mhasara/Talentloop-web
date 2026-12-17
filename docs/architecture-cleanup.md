# Architecture cleanup

## Active folders

- `src/features/careers`: Public pages and authenticated candidate portal.
- `src/pages/hr`: HR dashboard, jobs, application queues, evidence workspace, interview planning.
- `src/pages/admin`: Admin dashboard, users, HR users, security, audits, settings.
- `src/components/auth`, `src/components/layout`, `src/lib`, `src/routes`: Shared authentication, layout, navigation, authorization.
- `supabase/functions`: Candidate intake and access, evidence AI, document access, staff administration.
- `supabase/migrations`: Immutable database history and additive security/evidence migrations.
- `tests`: Current security/AI tests and historical migration regression tests.
- `docs/history`: Archived earlier architecture documents.

## Routes

- Public: `/careers`, `/careers/:vacancySlug`, `/apply/:vacancySlug`.
- Candidate: `/candidate/dashboard`, `/candidate/applications`, `/candidate/evidence`, `/candidate/evidence-requests`, `/candidate/challenges`, `/candidate/assessments`, `/candidate/notifications`, `/candidate/profile`. Application workspaces use `/candidate/applications/:applicationId`.
- HR: `/hr/dashboard`, `/hr/jobs`, `/hr/job-reality`, `/hr/applications`, `/hr/evidence`, `/hr/evidence-requests`, `/hr/challenges`, `/hr/assessments`, `/hr/interview-planning`, `/hr/decisions`, `/hr/analytics`. Job and application details are nested routes.
- Admin: `/admin/dashboard`, `/admin/users`, `/admin/hr-users`, `/admin/security`, `/admin/audit-logs`, `/admin/settings`.
- Authentication utilities: `/login`, `/auth/callback`, `/set-password`, `/reset-password`, `/access-denied`.

## Role matrix

| Action | Candidate | HR | Admin |
| --- | --- | --- | --- |
| Public jobs and apply | Yes | Yes | Yes |
| Own profile, applications, evidence, requests, challenges, assessments, notifications | Own only | Managed job scope | Administration only where explicitly granted |
| Job reality and requirements | No | Managed jobs | No direct workflow access |
| Evidence review and verification | No | Managed applications | No direct workflow access |
| Interview planning and human hiring decisions | No | Managed applications | No direct workflow access |
| HR accounts, account status, settings, security, audits | No | No | Yes |

Authorization is enforced in RLS, scoped RPCs, Storage policies, and Edge Functions. Browser route guards only provide navigation.

## Reused and removed modules

Reused: profiles/staff_profiles, candidates, vacancies, applications, candidate_documents, interviews, notifications, application_events, audit_logs, and the public career portal. Existing application_ai_findings and legacy hiring requests remain for compatibility; evidence resolution uses the new normalized entities.

Removed from active frontend: old role dashboards, recruiter ATS workspaces, capability/internal planning views, obsolete Admin operations/configuration/inbox screens, unused visual components, and Candidate Journey route. Removed from active Edge Functions: capability/insights/match agents, candidate message, old CV suggestion endpoint, and Admin operations endpoint. Historic database entities are retained.

## Legacy term audit

Every occurrence found by the requested search is listed in `docs/legacy-term-inventory.csv` with path, line, term, and classification. `KEEP` covers immutable migrations and historical regression tests. `MOVE` covers earlier design documents placed in `docs/history`. `RENAME` covers two compatibility column names in development seed data; replacing those requires a separate database column migration. Active application and Edge Function code has zero occurrences.

## Database migrations

- `202610060001_target_roles.sql`: Three-role mapping.
- `202610060002_three_role_security.sql`: Scoped RLS, ownership, and role enforcement.
- `202610060003_evidence_access.sql`: Evidence-resolution entities and access.
- `202610060004_requirement_backfill.sql`: Existing vacancy requirements.
- `202610060005_scoped_hr_summaries.sql`: HR-specific summaries.
- `202610060006_scoped_hr_operations.sql`: Scoped HR operations.
- `202610060007_evidence_ai_runs.sql`: AI run records and access.
- `202610060008_fix_evidence_ai_audit_actor.sql`: Audit actor correction.
- `202610060009_architecture_cleanup.sql`: HR job creation and Admin user directory.
- `202610060010_hr_job_interview_api.sql`: HR job edit and interview scheduling.
- `202610060011_candidate_account_status.sql`: Audited candidate account restriction.

These are additive or access-control migrations. No production-data tables were dropped.

## Edge Functions

Active: `manage-staff-user`, `submit-application`, `suggest-application-details`, `candidate-journey`, `candidate-document-access`, `evidence-ai`. Groq access is server-side only through `evidence-ai` and validated CV suggestion flow. The AI never records a hiring decision.

## Remaining technical debt

- Legacy database tables, columns, and historical RPCs need an inventory and data migration before retirement. Retaining them preserves production data and migration replay.
- Candidate module landing pages currently link into per-application workspaces; task-specific aggregated queues are the next UI refinement.
- The main bundle exceeds Vite's 500 kB warning threshold; split shared/admin code further.
- Run browser end-to-end checks against a real Supabase project for email authentication, CV autofill, Storage, and RLS.
