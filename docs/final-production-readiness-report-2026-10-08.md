# Final Production-Readiness Report

Date: 2026-10-08

## 1. Scope and architecture

The active product is EvidenceLoop: Job Reality, CV interpretation, adaptive application, Evidence Passport, gap resolution, challenges, assessments, interview planning, human decisions, and candidate growth reporting. The browser is React/TypeScript/Vite. Supabase provides Auth, PostgreSQL, RLS, Storage, and Edge Functions.

```mermaid
flowchart LR
  C[Candidate browser] --> A[Supabase Auth]
  H[HR browser] --> A
  C --> E[Edge Functions]
  H --> E
  E --> R[(PostgreSQL + RLS)]
  E --> S[(Private Storage)]
  E --> G[Groq]
  E --> L[Audit logs]
```

## 2. Routes and roles

Active routes are Careers, Apply, Candidate Evidence, Candidate Growth, HR queues/workspaces, and Admin controls. The active application model is Candidate, HR, and Admin. Human HR decisions remain authoritative; AI cannot hire, reject, rank, or verify a person.

## 3. Database, RLS, and storage

Candidate/application, requirement/evidence, challenge, assessment, AI run, interview-plan, decision-ledger, and growth-report tables use UUID keys, foreign keys, checks, ownership/scope policies, and audit-aware RPCs. Duplicate applications are prevented by `unique(candidate_id, vacancy_id)`. Open evidence requests and active assessments have partial unique indexes. Evidence triggers reject cross-application requirement/document links.

RLS is enabled on candidate-sensitive tables. Policies use candidate ownership or HR application/vacancy scope; no `USING (true)` policy was found. The `candidate-private` bucket is private, PDF-only, limited to 10 MB, and accessed through short-lived signed URLs after server-side ownership checks.

## 4. Edge Functions and AI

Groq is not referenced by active browser source. Calls are server-side in Edge Functions using `GROQ_API_KEY`. Existing functions authenticate JWTs, resolve candidate ownership or HR scope, minimize context, rate-limit several operations, treat supplied text as untrusted, and validate provider responses before persistence.

`evidence-ai` has the strongest shared contract: approved evidence statuses, requirement/source ID checks, bounded fields, and human-review enforcement. The interview-plan validator now also rejects duplicate requirement IDs before saving. Prompt versions are recorded for the evidence, hidden-capability, growth-report, and related persisted AI outputs, but prompts are not yet fully centralized into one registry.

## 5. Legacy classification

| Terms | Classification | Reason |
|---|---|---|
| recruiter, interviewer, hiring_manager, employee | KEEP FOR HISTORY | Retained migrations and compatibility/security tests; not active frontend architecture. |
| recruiter/interviewer/hiring-manager workspace code | REMOVE from active product | Already removed or excluded by the architecture-shape test. |
| old role seed data and role-specific historical tables | MOVE/RENAME only through a planned data migration | Do not mutate immutable migrations in place. |
| onboarding and internal_mobility terminology | KEEP FOR HISTORY | Historical product records/docs; no active route was found. |

## 6. Validation performed

- `npm run build`: passed. Vite reports one client chunk above 500 kB and recommends code splitting.
- `npm run lint`: passed.
- `npm run test:architecture`: passed.
- `npm run test:foundation`: passed.
- `npm run test:cv-suggestions`: passed.
- Editor diagnostics for the changed interview-plan Edge Function: none.
- Deno Edge Function tests: not runnable in this environment because the `deno` CLI is unavailable.
- Vite demo server: responds at `http://127.0.0.1:5173`; without Supabase variables it shows clearly labelled public demo vacancies and does not create fake authenticated sessions.

## 7. Open production work

This pass does not claim full production readiness. Before release, install Deno and run every Edge/security test; centralize all prompts and API response envelopes; add integration coverage for the full Candidate A/B IDOR matrix, storage MIME/content inspection, malformed/timeout/429 provider failures, and RLS policies against a real Supabase instance; paginate HR queues; and complete the supplied end-to-end scenario with seeded data. The public no-credentials mode is for presentation only and must not be used as a production deployment.

## 8. Deployment checklist

Apply migrations in timestamp order, configure only public Supabase values in the browser, set server-only Edge secrets, deploy all functions listed in `supabase/config.toml`, verify private storage and redirect URLs, run build/lint/security/integration suites, and review audit-log output without exposing document text, tokens, passwords, SQL, or provider secrets.