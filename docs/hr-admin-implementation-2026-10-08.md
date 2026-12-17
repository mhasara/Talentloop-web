# HR and Admin implementation — 2026-10-08

## Architecture

The existing React, Supabase Auth, candidate portal, and Apply flow remain in place. HR uses the current `/hr` workspace and Admin uses `/admin`. New HR screens read structured requirement evaluations and use scoped PostgreSQL RPCs for mutations. Groq is reached only through Edge Functions after authentication and HR job/application scope checks. Candidate names are omitted from Groq context in the job-wide assistant. AI drafts do not change decisions or evidence states.

### Frontend files

- `src/pages/hr/HRCommandCenterPage.tsx`: attention metrics, uncertainty, ready applications, recent evidence, consistency review, overlooked capabilities.
- `src/pages/hr/HREvidenceWorkspace.tsx`: structured overview, requirements, uncertainty, decision ledger, challenge context, assistant, interview plan.
- `src/pages/hr/HRRequirementMatrix.tsx`: current evidence states and minimum resolution actions.
- `src/pages/hr/HRResolutionPanel.tsx`: targeted requests, review status, challenge partial acceptance, assessment rubric and human review.
- `src/pages/hr/HRInterviewPanel.tsx`, `HRInterviewPlan.tsx`: scheduled interviews, structured AI draft, human observations.
- `src/pages/hr/HRComparisonPage.tsx`, `HRJobEvidenceAssistant.tsx`: unranked evidence matrix and scoped job-wide questions.
- `src/pages/hr/HRJobRealityAssistant.tsx`, `HREvidenceAssistant.tsx`: scoped draft assistants.
- `src/pages/hr/HRProcessMetrics.tsx`, `HRQueuesPage.tsx`: process-quality analytics.
- `src/pages/admin/AdminOperationsPanel.tsx`, `AdminCommandCenterPage.tsx`: AI health, usage pressure, security events.
- `src/features/careers/CandidateResolutionPanel.tsx`: candidate-visible request reason, accepted response, and assessment expectations.
- `src/App.tsx`: adds `/hr/jobs/:jobId/compare`; existing routes remain.

### Database

Migrations `202610080001` through `202610080013` add the HR decision ledger, manual requirement resolution, scoped control-center summary, interview observations, Admin operational summary, HR assistant rate limits, request lifecycle, partial challenge review, process-quality analytics, enforced ledger entry points, Job Reality assistant rate limits, assessment rubrics, job-wide assistant scope, and structured interview plans. All new candidate-sensitive tables use RLS. Candidate users cannot read decision ledger entries, private HR notes, interview observations, or interview plans. HR may read only assigned job/application records; Admin receives operational aggregates rather than HR decision access.

Direct authenticated execution of `move_application` and the older assessment assignment RPC is revoked. The HR UI uses `record_hr_decision`, `advance_hr_application`, and `assign_candidate_assessment_v3`. Server-side validation checks role, scope, stage transition, requirement ownership, evidence references, reasons, assessment targeting, and audit records. Candidate-visible Growth Report feedback remains a separate explicit HR action.

### Edge Functions and environment

New functions: `hr-evidence-assistant`, `hr-job-evidence-assistant`, `hr-job-reality-assistant`, and `hr-interview-plan`. All are registered in `supabase/config.toml`; handlers verify the bearer token and check HR scope. Existing `evidence-ai` supplies challenge re-analysis, assessment draft/evaluation, and other evidence tools. Required server secrets: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`; optional `GROQ_MODEL` and `ALLOWED_ORIGIN`. No Groq key belongs in a `VITE_` variable.

## Verification

- `npm run build`: passed; Vite reports a 549 kB main-chunk advisory.
- `npm run lint`: passed.
- `npm run test:job-reality`: passed with all migrations replayed and new role, ledger, request, assessment, challenge, interview, and RLS checks.
- `npm run test:phase1`: passed.
- `npm run test:architecture`: passed.
- HR, candidate, and evidence AI Deno Edge tests: 19 passed, including unsigned/unscoped denial and unsupported or malformed AI output.

## Manual demo sequence

1. Apply migrations in filename order and deploy the four new Edge Functions plus changed `evidence-ai` and candidate functions as needed. Set server secrets.
2. Sign in as Admin. Open `/admin/dashboard`, `/admin/users`, `/admin/hr-users`, `/admin/security`, `/admin/audit-logs`, and `/admin/settings`. Invite HR and verify server-side role changes and audit entries.
3. Sign in as an assigned HR account. Open `/hr/dashboard`, create or open a job, record Job Reality, review assistant suggestions, and approve edits manually.
4. Open `/hr/applications/:applicationId`. Review the Overview, Requirements, Evidence, Uncertainty, Requests, Challenges, Assessments, Interview, Decision, and Activity tabs. Submit a targeted request, respond as the candidate, and resolve it as HR. Review an attached challenge and focused assessment.
5. Generate the structured interview draft, conduct a human interview, and record the human observation. Open `/hr/jobs/:jobId/compare` to compare evidence without ranking.
6. Record an HR decision with evidence considered and remaining uncertainty. Reject a test application, then explicitly publish candidate-visible feedback. Confirm candidate Growth Report does not contain the private decision rationale or HR notes.
7. Repeat as a different candidate, out-of-scope HR, and Admin to verify route, RPC, RLS, and Edge boundaries.

## Known limitations

- No live Supabase migration/deployment or browser end-to-end check was performed in this workspace. The manual demo above remains necessary against the target project.
- Job-wide AI context is capped at 50 applications and 40 requirements per call. The comparison table remains the source of truth; AI answers may omit records outside those limits.
- AI answers are schema/citation checked, but HR must verify every cited record and decide independently.
- Existing applications without structured requirement evaluations display `UNKNOWN` until HR reviews their evidence.
- Admin displays usage pressure near hourly AI limits; rejected rate-limit attempts are not persisted as separate events.
