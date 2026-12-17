# Hiring evidence resolution: first working slice

The review starts with the published vacancy description, requirements, and required skills. HR checks candidate claims against source material, then receives one draft evaluation per published requirement. The questions for each requirement are: what evidence supports it, what remains uncertain, and what minimum action resolves that uncertainty? Assessment, a human HR interview, and a human decision follow where needed. The application queue is not a candidate ranking.

## Architecture and files

- `supabase/functions/candidate-match-agent/index.ts` checks the caller's recruitment permission and application scope, limits use, evaluates every published requirement, validates the provider response, and stores an advisory finding in `application_ai_findings` with its audit event. The existing function name and JSON finding kind remain for compatibility with current callers and historical records.
- `src/pages/hr/HRCandidateMatchPage.tsx` starts a requirement evaluation from HR reviewed CV excerpts and displays the status, claim, evidence, uncertainty, and minimum resolution action for each requirement.
- `src/pages/hr/HREvidenceWorkspace.tsx` reads the latest finding and presents requirements and unresolved questions beside the existing human decision workflow.
- `src/pages/hr/HRATSPage.tsx` presents the same requirement evaluations in the HR application queue.
- `tests/candidate-match-edge.test.ts` covers the Edge Function contract and refusal to label CV claims `VERIFIED`.

The six status values are `VERIFIED`, `SUPPORTED`, `PARTIAL`, `UNVERIFIED`, `UNKNOWN`, and `CONTRADICTORY`. A CV only contains candidate claims, so this function never assigns `VERIFIED`. Independent evidence and a human check are required before that label is appropriate. AI findings have `NEEDS_REVIEW` status and do not change application stages or create hiring decisions.

## Database and environment

This slice uses the existing `application_ai_findings` JSONB table and audit log; no migration is needed. The deployed function uses Supabase's server credentials and `GROQ_API_KEY`, with optional `GROQ_MODEL` and `ALLOWED_ORIGIN`. None belongs in frontend `VITE_` variables. Supabase RLS protects reading saved findings; the Edge Function checks the user's permission and assigned application before using the service role for persistence. CV text is not written into audit logs.

## Verification

Run `npm run build` and `npx deno test --allow-env --allow-net tests/candidate-match-edge.test.ts`. Then review a test application with at least one published requirement in `/hr/candidate-match`, inspect each requirement in `/hr/applications/:applicationId`, and confirm the AI finding has no candidate ranking or overall AI score. HR must inspect the original source before recording a decision.
