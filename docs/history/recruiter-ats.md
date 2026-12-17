# Recruiter ATS increment

## Architecture and files

The recruiter workspace at `/recruiter/pipeline` reads vacancies and applications through the signed-in user's Supabase session. Existing RLS limits these records to the assigned recruiter. Stage changes and interview scheduling use the existing audited PostgreSQL functions. Private notes use a new security-definer function that checks active recruiter ownership, validates the note, and writes an audit event. The existing `candidate-match-agent` Edge Function compares recruiter-supplied CV evidence with vacancy criteria, stores advisory findings, and requires human review. No service-role key is used by the browser.

- `src/pages/recruitment/RecruiterATSPage.tsx`: filtered queue, application detail, stage history, interview actions and private notes.
- `src/pages/recruitment/role-workspaces.css`: responsive ATS layout.
- `src/App.tsx`: routes the recruiter pipeline to the ATS page.
- `src/pages/hr/HRRecruitmentPages.tsx`: displays only supported HR stage transitions.
- `supabase/migrations/202609290002_recruiter_ats.sql`: note RPC and server-side stage transition validation.
- `tests/recruitment-core.mjs`: role, note and transition regression checks.

## Deploy and verify

Apply Supabase migrations in order, including `202609290002_recruiter_ats.sql`, using the project's normal Supabase migration workflow. No new frontend environment variables are needed. The existing AI comparison requires `GROQ_API_KEY` as a Supabase Edge Function secret; `GROQ_MODEL` is optional.

Run `npm run build`, `npm run lint`, and `npm run test:recruitment` from `talentloop-web`. In a connected project, sign in as a recruiter assigned to an open vacancy, submit a public application, then check filtering, stage changes, notes and interview scheduling. Paste at least 50 characters of job-related CV evidence into AI evidence review and confirm that the result is saved without changing the application stage. Confirm another recruiter cannot access the application or add a note. Confirm a recruiter cannot mark an application as hired.

## Current limits

The ATS core does not yet include candidate messaging, offer drafting and approval, private document preview, or workflow automation. The existing interview RLS lets a recruiter see interviews they scheduled. A reassigned recruiter may need HR help to review earlier interviews until an audited reassignment workflow is added.
