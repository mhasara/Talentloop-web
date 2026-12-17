# EvidenceLoop Hiring Evidence Resolution System

EvidenceLoop is a hiring-evidence workflow for Candidates, HR, and Admin. It turns job reality and requirements into explainable evidence states, then supports evidence requests, challenges, assessments, interviews, and human decisions. AI drafts are advisory only.

## Architecture

- React, TypeScript, and Vite provide the browser application.
- Supabase Auth authenticates staff and candidate sessions; PostgreSQL and RLS enforce scope.
- Supabase Storage keeps candidate documents in the private `candidate-private` bucket.
- Edge Functions authenticate requests, resolve ownership or HR scope, minimize AI context, call Groq server-side, validate output, and persist only approved workflow data.
- The active workflow is `Job Reality -> Requirements -> Evidence -> Evaluation -> Resolution -> Human Decision`.

The active roles are `CANDIDATE`, `HR`, and `ADMIN`. Legacy recruiter, interviewer, hiring-manager, and employee entities remain in historical migrations and compatibility tests only; see [the final production-readiness report](docs/final-production-readiness-report-2026-10-08.md).

## Setup

1. Install Node.js and dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Apply Supabase migrations in timestamp order and configure Edge Function secrets separately: `SUPABASE_SERVICE_ROLE_KEY`, `GROQ_API_KEY`, optional `GROQ_MODEL`, and `ALLOWED_ORIGIN`.
4. Start the app with `npm run dev`.

Server secrets must never be placed in Vite variables or committed to the repository.

With no Supabase variables present, the app intentionally opens in clearly labelled public demo mode with two local sample vacancies. It does not provide fake authentication or write application data. Add the Supabase variables before demonstrating live applications, candidate accounts, HR review, or Admin workflows.

The workflow is Job Reality ? Job Requirements ? Candidate Claims ? Candidate Evidence ? Requirement Evaluation ? Uncertainty ? Evidence Resolution ? Assessment ? Human HR Interview ? Human Decision.

Each requirement asks: What evidence supports it? What remains uncertain? What minimum action resolves the uncertainty? Evaluations use VERIFIED, SUPPORTED, PARTIAL, UNVERIFIED, UNKNOWN, or CONTRADICTORY. AI drafts analyses and questions; HR records employment decisions.

See [architecture cleanup](docs/architecture-cleanup.md), [three-role security](docs/three-role-security.md), [evidence AI layer](docs/evidence-ai-layer.md), and [the final production-readiness report](docs/final-production-readiness-report-2026-10-08.md).

## Local validation

Run `npm run build`, `npx tsc -b --pretty false`, `npm run lint`, `npm run test:phase1`, `npm run test:cv-suggestions`, and `node tests/three-role-security.mjs`. Edge Function contract tests under `tests/*-edge.test.ts` require the Deno CLI. The phase-one suite validates retained historical migrations.
