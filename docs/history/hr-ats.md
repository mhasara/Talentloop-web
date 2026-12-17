# HR command center and application ATS

## Architecture and workflow

Public career applications now enter the HR intake queue without a recruiter assignment. HR can see every application at `/hr/candidates`, or filter to applications with an AI evidence review. AI findings are explainable evidence with limitations; they are not scores or decisions. HR records a separate 1–5 human assessment and recommendation. A `PROCEED` review is required before HR assigns an active recruiter. That recruiter then sees the application in `/recruiter/pipeline` and can arrange interviews. HR can follow stage history, interviews and candidate contact from its application workspace.

The dashboard at `/hr` prioritizes unreviewed applications, recruiter handoffs, hiring requests and overdue pipeline work. The other diagram responsibilities link to existing vacancy, policy, capability and analytics pages. Functions that still need domain workflows are described as pending rather than shown as active controls.

## Files and database changes

- `src/pages/hr/HRDashboardPage.tsx` and `src/components/layout/dashboard-modern.css`: task focused HR command center.
- `src/pages/hr/HRATSPage.tsx` and `src/pages/hr/hr-ats.css`: complete HR application queue, filters, AI findings, human assessment, recruiter assignment, contact history and stage actions.
- `src/pages/hr/HRCandidateMatchPage.tsx`: accepts an application link from the ATS.
- `src/App.tsx` and `src/lib/hr-navigation.ts`: HR route and navigation.
- `supabase/migrations/202609290003_hr_ats.sql`: `hr_application_reviews`, `hr_candidate_messages`, HR review and assignment RPCs, dashboard counts, public application intake routing, RLS, indexes and audit events.
- `supabase/functions/hr-candidate-message/index.ts`: HR authenticated candidate email through Resend. The service-role key stays in Edge Function secrets.
- `tests/recruitment-core.mjs`: database authorization, routing, review, assignment and contact audit checks.

## Environment and deployment

Apply migration `202609290003_hr_ats.sql` after `202609290002_recruiter_ats.sql`. The migration routes existing unreviewed `APPLIED` public applications back to HR intake and records the prior recruiter assignment in the audit log. Deploy the `hr-candidate-message` Edge Function.

Candidate email needs the existing Supabase secrets `RESEND_API_KEY`, `CANDIDATE_EMAIL_FROM`, and `ALLOWED_ORIGIN`. The AI evidence review uses the existing `candidate-match-agent` and `suggest-cv-details` functions and their `GROQ_API_KEY` secret. No service-role key belongs in Vite environment variables.

## Verification

From `talentloop-web`, run `npm run build`, `npm run lint`, and `npm run test:recruitment`. In a connected Supabase project, submit a public application, verify that HR sees it and the recruiter does not, save a human `PROCEED` assessment, assign an active recruiter, then verify recruiter access and interview scheduling. Run an AI comparison and confirm it appears only as evidence. Send a candidate email and confirm delivery and audit history. Test another recruiter and a candidate account cannot read HR reviews or contact records.

## Remaining domain work

Headcount and budget controls, vacancy templates, offer approval, background verification, HRIS handoff, onboarding checklists, document governance, candidate feedback and retention automation require separate data models and authorization flows. The dashboard does not claim these are complete.
