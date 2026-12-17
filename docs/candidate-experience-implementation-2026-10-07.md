# Candidate experience implementation — 2026-10-07

## Architecture and routes

The existing React application and Supabase Auth/Apply flow remain in place. Candidate pages use the existing candidate routes, including `/candidate/applications/:applicationId`. The dashboard, profile, Evidence Passport, Evidence Library, application workspace, challenges, assessments, Job Reality, timeline, assistant, and Growth Report live under `src/features/careers/`. HR requirement rules, review, and candidate-visible feedback controls live under `src/pages/hr/`.

Candidate mutations use audited, role-checked PostgreSQL functions. Groq operations use Supabase Edge Functions with server-owned candidate context and server-only `GROQ_API_KEY`. Storage downloads use short-lived signed URLs after ownership or assigned-HR scope checks. Migrations `202610070001` through `202610070014` add Job Reality, preferences, library, requirement rules, suggestions, assessments, challenges, reports, and RLS. Migration `014` fills missing reports for previously rejected applications without changing existing reports or decisions.

## Verification

- `npm run build`: passed (Vite reports an existing 544 kB main-chunk advisory).
- `npm run lint`: passed.
- `npm run test:phase1`: passed.
- `npm run test:job-reality`: passed; replays all migrations, including `014`.
- `npm run test:architecture`: passed.
- Candidate assistant, private library document, hidden capability, and growth-report Deno Edge tests: passed.
- `deno check` for the candidate assistant: passed.

## Deployment and manual checks

Apply the migrations in timestamp order, then deploy the added/changed Edge Functions listed in `supabase/config.toml`. Configure the existing Supabase keys and `GROQ_API_KEY`, `GROQ_MODEL`, and `ALLOWED_ORIGIN` as Edge Function secrets; do not add a browser Groq key. In a real Supabase project, sign in as two separate candidates and scoped HR users. Verify cross-candidate denials, private PDF signing, CV correction and adaptive questions, library evidence linking, challenge submission, focused assessment assignment, rejection report, and explicit feedback publishing. This local run did not deploy to Supabase or perform browser end-to-end checks.
