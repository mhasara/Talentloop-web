# EvidenceLoop gap audit — 2026-10-07

This report records the repository state before the next implementation change. It is based on source and migration inspection, not a live Supabase deployment audit. The working tree already contains extensive uncommitted changes; preserve those files and the historical migrations.

## Architecture and feature disposition

| Area | Disposition | Current state and gap |
| --- | --- | --- |
| Auth, sessions, login, password setup/reset | KEEP | Supabase Auth and route guards are present. Candidate email access uses Auth. The older project brief describes unauthenticated candidates, while the newer EvidenceLoop brief explicitly preserves working candidate Auth; the current flow follows the newer brief. Live email and session checks remain necessary. |
| Public Careers, job detail, Apply, CV upload | KEEP | Existing pages, submission Edge Function, private document access and CV preview are present. Preserve their contracts while changing job design. |
| Candidate, HR, Admin routes and menus | KEEP | The active route map uses these three roles. Former role pages have been removed from active routing; historical migrations and data remain. |
| Recruiter, interviewer, hiring manager, employee workspaces | DISABLE / REMOVE LATER | Legacy tables and migrations remain for compatibility. Do not drop data or old columns without a measured data migration. |
| Job Reality editor | IMPROVE | `HRJobsPage.tsx` edits vacancy description and string arrays. It lacks structured responsibilities, importance, evidence expectations, equivalent evidence, resolution strategy, technology stack, autonomy, collaboration, support, and success criteria. |
| Job requirements | IMPROVE | `job_requirements` exists and is synced from vacancy arrays. It has required/preferred priority, but no explicit importance, category, evidence expectations or equivalent-evidence rule. Sync currently deactivates all rows before upserting; structured metadata must be preserved on matching keys. |
| Candidate evidence and resolution | KEEP / IMPROVE | Claims, evidence, requests, challenges, assessments, versioned evaluations and links exist. Candidate and HR workspaces are present; some module pages remain navigation hubs. |
| CV interpretation | KEEP / IMPROVE | Preview, confirmed interpretation and corrections exist. A dedicated interpretation version history is still missing. |
| Interview and human decision | KEEP / IMPROVE | Existing interview and decision flows are retained. Dedicated interview plan/question/evidence and growth report entities from the target model are missing. |
| AI | KEEP / IMPROVE | Groq is server-side; `ai_analysis_runs` records drafts. Job Reality suggestions with explicit HR acceptance are missing. |
| Admin, audit and security | KEEP / IMPROVE | Admin screens, scoped RPCs, RLS and audit records exist. Audit of a live project's grants, Storage policies, redirects and secrets remains necessary. |
| UI foundation | IMPROVE | Existing styles and components are reused. Main bundle exceeds 500 kB; accessibility and browser workflow checks remain. |

## Database mapping

Reuse `profiles`/`staff_profiles`, `candidates`, `vacancies`, `applications`, `candidate_documents`, `interviews`, `notifications`, `application_events`, and `audit_logs`. `job_requirements`, `candidate_claims`, `candidate_evidence`, `requirement_evaluations`, `requirement_evidence_links`, `evidence_requests`, `candidate_challenges`, `assessments`, submissions/evaluations, CV interpretations, and `ai_analysis_runs` already exist. Do not create duplicate tables for these.

Missing dedicated records include structured Job Reality items, adaptive questions/answers, interview plans/questions/evidence, hiring decision history, growth reports/actions, candidate preferences, and CV interpretation versions. Their implementation should follow the working Job Reality module and be added only when the corresponding flow is ready.

## Role and access matrix

| Capability | Candidate | HR | Admin |
| --- | --- | --- | --- |
| Public careers and Apply | Public access | Public access | Public access |
| Own application and evidence | Own records | Assigned job scope | No ordinary hiring access |
| Job design and application review | No | Managed jobs | No ordinary hiring access |
| Human verification and hiring decision | No | Managed applications | No ordinary hiring access |
| Accounts, settings and audit | No | No | Administrative scope |

Browser guards are navigation only. Database RLS, scoped RPCs and Edge Functions are the authorization boundary. Historical role names in immutable migrations are not active application roles.

## Route map

Public: `/careers`, `/careers/:vacancySlug`, `/apply/:vacancySlug`. Candidate: `/candidate/dashboard`, `/candidate/profile`, `/candidate/applications`, `/candidate/applications/:applicationId`, `/candidate/evidence`, `/candidate/evidence-requests`, `/candidate/challenges`, `/candidate/assessments`, `/candidate/notifications`. HR: `/hr/dashboard`, `/hr/jobs`, `/hr/jobs/new`, `/hr/jobs/:jobId`, `/hr/jobs/:jobId/reality`, `/hr/applications`, `/hr/applications/:applicationId`, plus evidence, challenges, assessments, decisions and analytics routes. Admin: `/admin/dashboard`, `/admin/users`, `/admin/hr-users`, `/admin/security`, `/admin/audit-logs`, `/admin/settings`.

## Verification baseline

`npm run build` and `npm run lint` pass on this working tree. Build reports a 536.58 kB main JavaScript chunk. This does not verify a deployed Supabase project or candidate email delivery.

## Implemented after this audit

`202610070001_job_reality_details.sql` adds structured responsibilities and job context without changing vacancy description or requirement arrays. `HRJobsPage.tsx` loads and saves these fields only for a managed job. A scoped database function validates the fields, preserves matching responsibility rows, and writes an audit record. `tests/job-reality.mjs` checks HR scope, validation, and row preservation. No new environment variables are needed.

## Next implementation slice

Add structured importance, category, evidence expectations, equivalent-evidence rules, and resolution strategy to existing `job_requirements`, with an HR editor that preserves stable requirement IDs and candidate evidence links. Then add explicit HR acceptance for AI Job Reality suggestions. Do not add candidate AI flows before the requirement model works end to end.
