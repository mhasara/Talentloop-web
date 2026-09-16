# Recruitment System Implementation Roadmap

Each phase must pass functional, authorization and RLS tests before the next phase begins.

## 1. Authentication and staff access — in progress

- Supabase email/password authentication
- Staff profiles with six human roles and normalized permission assignments
- Permission-protected routes and dashboards
- HR invitations and activation/deactivation Edge Function
- Append-only audit logs with actor and before/after metadata
- Database authorization helpers and RLS/security regression tests
- Remaining for Phase 2: role/permission assignment UI and typed department administration

## 2. HR onboarding

- Onboarding templates and tasks
- Employee onboarding instances
- Private employee document storage
- Task ownership, deadlines, approval and reminders
- 30/60/90-day reviews

## 3. Organization and capability

- Departments, job roles and role requirements
- Skills graph and verification
- Employee skills and proficiency history
- Capability requests and approvals
- Explainable BUILD/MOVE/HIRE analysis with human decisions

## 4. Internal mobility

- Talent search and skill-gap analysis
- Internal opportunities
- Employee interest and applications
- Transfer review without automatic employment decisions

## 5. External recruitment

- Vacancies generated only from approved HIRE decisions
- Separate candidates and applications domains
- Public career portal and private document storage
- Duplicate candidate controls
- Public application references and email OTP status access

## 6. Recruitment workflow

- Configurable stages and history
- Interviews, structured scorecards and feedback
- Candidate communications and scheduling
- Offers and approvals
- Recruitment SLAs, tasks and escalation

## 7. Automation and analytics

- Trigger → Condition → Action engine
- Safe reminders, alerts and task creation
- Quality-of-hire, sourcing and interview-effectiveness analytics
- Retention expiry, anonymization and compliance reporting

## Cross-cutting completion requirements

- RLS and least privilege for every table
- Server validation for sensitive mutations
- Private Storage with short-lived signed access
- Rate limits for public endpoints
- Audit logs for sensitive actions
- Consent and retention enforcement
- Explainability and mandatory human employment decisions
- Unit, integration, RLS and end-to-end tests
