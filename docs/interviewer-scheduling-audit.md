# Interview scheduling audit — 13 October 2026

## KEEP

- Supabase Auth and `staff_profiles` identity model.
- Candidate ownership through `candidates.auth_user_id`.
- HR vacancy and application scoping through `can_manage_vacancy` and `can_review_application`.
- Existing `interviews`, HR interview evidence, AI interview plan, audit log, candidate dashboard, and Groq configuration.

## IMPROVE

- The historical Interviewer role is active again with only its original workspace, assigned interview, scoring, notification, and self-profile permissions.
- Admin invitations now accept Interviewer accounts and keep the existing secure invite/password setup process.
- The empty Interviewer screen now loads assignment-scoped scheduling work.
- HR scheduling now supports panels and candidate self-booking instead of requiring one fixed HR-selected time.

## REUSE

- A confirmed slot creates one existing `interviews` record for each panel member.
- HR's existing interview plan is shared only after HR creates the scheduling request, which marks the latest plan approved.
- Interviewer observations use a separate notes record for later HR review and cannot change the application stage or decision.

## MOVE

- Time calculation and booking checks run in PostgreSQL functions. The browser displays options but never decides availability.
- Recovery detection runs in a trusted scheduled Edge Function. Groq is limited to strict voice intent extraction.

## CREATE

- Scheduling requests, panel assignments, interviewer availability, slots, bookings, events, exceptions, voice attempts, settings, interviewer profile details, and limited interview notes.
- HR scheduling dashboard and application-level scheduling form.
- Interviewer dashboard, availability form, and assigned interview page.
- Candidate slot booking, decline, alternate-time, human-support, and automated-call consent controls.
- Provider interfaces for voice calling; the internal scheduling workflow does not depend on a telephony vendor.

## REMOVE LATER

- Keep the old direct HR interview scheduler during rollout. Remove it only after production scheduling data and user training are verified.

## Current limitation

No telephony vendor credentials or implementation were supplied. The provider adapter therefore fails safely, records `VOICE_FOLLOWUP_FAILED`, and creates an HR exception. Web scheduling, reminders, consent checks, strict intent processing, and atomic voice-origin booking are implemented independently.
