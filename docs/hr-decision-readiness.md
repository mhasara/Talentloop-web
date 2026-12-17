# HR Decision Readiness implementation

## Architecture and files

- `src/pages/hr/HRDecisionReadiness.tsx` calls a scoped PostgreSQL RPC and explains issues in the application Decision tab.
- `src/pages/hr/HREvidenceWorkspace.tsx` keeps nine task tabs, shows resolved and unclear requirements in Overview, and submits final HR decisions with a fresh server check.
- `src/pages/hr/HRCommandCenterPage.tsx` shows attention counts, recent evidence, and applications for decision review.
- `src/pages/hr/HRAIEvidencePanel.tsx` renders source explanations in a readable grid. Groq runs remain advisory; this component never sets readiness.
- `src/pages/admin/AdminSettingsPage.tsx` exposes the organization override switch.
- `supabase/migrations/202610080023_human_decision_readiness.sql` adds append-only checks and overrides, scoped RLS, an audited RPC, and a guarded final decision RPC.
- `supabase/migrations/202610080024_replace_placeholder_requirement_labels.sql` relabels only the identified closed artificial test records, preserving IDs and history.
- `supabase/seed.sql` adds three clearly synthetic candidate applications with ten requirement-level example evaluations. It creates no AI runs or Auth accounts.

## Deterministic rules

The database evaluates current active requirements and the latest evaluation for each. CRITICAL and HIGH requirements need a human review or verified source evidence. The check also counts open challenges, checkpoints, evidence, requests, assessments, and unreviewed contradictions. A required interview needs a completed interview plus a human observation or scorecard. Required licensing, work authorization, legal, and compliance requirements need a VERIFIED HR evaluation; otherwise readiness is BLOCKED.

Any nonmandatory issue produces NEEDS_REVIEW. No issue produces READY. Groq output is not read by these functions. A new evaluation after an earlier human review can reopen an issue.

OFFER and REJECT run a new check inside the audited decision transaction. NEEDS_REVIEW can be overridden only when the Admin system setting permits it and HR supplies a 20–2000 character reason. BLOCKED cannot be overridden. Private HR notes stay in the HR-only decision ledger. Optional candidate-visible feedback on REJECT uses the separate growth-report publish function in the same transaction.

## Security and configuration

The RPCs verify `can_review_application` on the server. Readiness and override tables grant authenticated users SELECT only, with application-scoped HR RLS. The original ledger writer is renamed and its direct execute grant is removed. No Edge Function or new environment variable is required; the existing Groq secret stays in Supabase Edge Functions.

Admin controls `decision_readiness_override_allowed` in system settings. Existing system rows are backfilled to `false`; organizations must explicitly enable overrides.

## Verification and demo

Run `npm run lint`, `npm run build`, `npm run test:hr`, and `npm run test:phase1`. The PGlite readiness test verifies HR scope, candidate denial, pending interview/challenge/evidence states, malformed AI output rejection, override policy, mandatory BLOCKED state, and the final decision gate. The seed test verifies repeatable sample data and targeted placeholder cleanup.

For a browser demo, sign in as an assigned HR user, open `/hr/dashboard`, choose a sample application, and inspect Overview, Evidence, and Decision. The Decision tab shows actions and status. Create a scheduled interview without a scorecard or observation to show NEEDS_REVIEW; complete it and record human evidence, then refresh to show READY. Use `/admin/settings` to demonstrate the explicit override policy.

## Limits

The sample candidate profiles have `.test` email addresses and no Auth accounts, so they support an HR walkthrough only. Candidate portal sign-in requires dedicated test Auth identities. Browser authentication and actual Groq responses still need a manual smoke test in the deployed environment. Readiness applies to OFFER and REJECT; intermediate stage changes remain in their existing audited workflows.
