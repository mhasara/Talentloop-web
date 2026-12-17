# HR workspace audit: Human Decision Readiness Check

| Area | Classification | Existing implementation and action |
| --- | --- | --- |
| Dashboard | IMPROVE | Keep four operational counts; restore concise attention, evidence changes, and decision sections without decorative charts. |
| Jobs and requirements | KEEP | `HRJobsPage`, `HRRequirementMatrix`, requirement rules and Job Reality already support scoped HR editing. |
| Application and evidence review | IMPROVE | Keep `HREvidenceWorkspace` and the requirement matrix. Add a deterministic readiness panel in Decision. |
| Uncertainty queue | MERGE | The consolidated `HRWorkQueuePage` replaces duplicate top-level lists; unresolved requirement detail remains in the application workspace. |
| Evidence requests | KEEP | `HRResolutionPanel` and the audited request RPC already support targeted requests and review. |
| Candidate challenges | KEEP | The challenge review RPC stores HR outcome and reason; the readiness rule must count OPEN challenges. |
| Assessments | KEEP | Existing focused assessment, rubric, submission, and HR review records are reused. |
| Human interviews | KEEP | Existing plan, scheduling, scorecard, and HR observation records are reused. Readiness checks completion and recorded human evidence. |
| Candidate comparison | KEEP | `HRComparisonPage` compares requirement states without ranking or match percentages. |
| Final decision | IMPROVE | The existing audited decision ledger remains the source of truth. OFFER and REJECT gain an atomic, server-side readiness gate. |
| Duplicate HR queue pages | REMOVE FROM UI | Legacy URLs remain aliases to filtered work; the repeated queue component was removed. |
| AI and Groq | KEEP | Existing Edge Functions generate drafts for HR review. Readiness uses PostgreSQL rules and does not invoke Groq. |
| RLS and audit | IMPROVE | New readiness rows are HR scoped and read only through RLS. Computation, overrides, and final decisions are audited. |

No candidate, admin, authentication, or Groq schema changes are needed. The readiness migration reuses existing requirements, evaluations, requests, challenges, checkpoints, assessments, interviews, and the HR decision ledger.
