# Recruitment System Web

Recruitment System uses React, TypeScript and Vite with Supabase Authentication and PostgreSQL RLS.

## Authentication architecture

- `HR`, `RECRUITER` and post-hire `EMPLOYEE` users authenticate with Supabase email/password sessions.
- Candidates do not have authenticated staff accounts. Candidate status access uses a separate application reference and verified email OTP flow.
- The browser receives only the Supabase project URL and publishable/anonymous key. These are safe to expose only when RLS is enabled and correctly tested.
- The Supabase service-role key is server-only. HR account provisioning, account disabling, role changes and onboarding operations must run in an Edge Function that independently verifies the caller is an active HR user and writes an audit record.
- Passwords are handled only by Supabase Authentication. HR should invite users to set a password or trigger a password-reset email; Recruitment System must never store or display plaintext passwords.

Supabase Authentication verifies credentials and issues short-lived JWT access tokens plus refresh tokens. The Supabase client restores and refreshes the browser session. PostgreSQL receives the JWT identity as `auth.uid()`, and RLS policies use that identity plus `staff_profiles.role` to decide which rows may be accessed. Authentication proves who the user is; RLS and server authorization decide what that user may do.

## Files

- `src/lib/supabase.ts` creates the single browser Supabase client.
- `src/components/auth/AuthContext.tsx` restores sessions and exposes sign-in/sign-out state.
- `src/components/auth/` contains the staff login and profile controls.
- `supabase/migrations/202609100001_staff_auth.sql` creates staff roles, profiles, audit logs and initial RLS.

## Environment variables

Copy `.env.example` to `.env` and replace the placeholders:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-anon-key
```

Never add `SUPABASE_SERVICE_ROLE_KEY` to a variable prefixed with `VITE_`.

## Setup and testing

1. Create or select a Supabase project and enable email/password authentication.
2. Apply the SQL migration with the Supabase CLI or SQL editor.
3. Create the first HR user in the Supabase dashboard, then insert its normalized email and Auth user UUID into `staff_profiles` with role `HR`.
4. Set the two frontend environment variables.
5. Run `npm install`, `npm run lint`, and `npm run build`.
6. Verify a valid HR user can sign in and sign out, invalid credentials show an error, and a user without a `staff_profiles` row cannot access protected business data.
7. Before implementing business modules, test RLS with HR, Recruiter, Employee, anonymous and inactive-user sessions.

## Deploy HR staff administration

The HR account screen calls a server-side Edge Function. Deploy it after linking the project:

```powershell
npx supabase functions deploy manage-staff-user
npx supabase secrets set ALLOWED_ORIGIN=http://localhost:5173
```

For production, set `ALLOWED_ORIGIN` to the exact deployed frontend origin. Supabase automatically provides the function with its project URL and server keys; never place those server keys in the Vite environment.

## Invitation redirect and email setup

In the hosted Supabase Dashboard, open **Authentication → URL Configuration** and set:

```text
Site URL: http://localhost:5173
Redirect URL: http://localhost:5173/auth/callback
```

Keep the exact production equivalents in the allowlist when deploying. The `manage-staff-user` function explicitly sends new invitations to `/auth/callback?next=/set-password`; Supabase will ignore that destination if it is not allowlisted and fall back to the Site URL.

For the branded invitation, open **Authentication → Email Templates → Invite user** and set the subject to:

```text
Welcome to Recruitment System — complete your account setup
```

Paste the contents of `supabase/templates/invite.html` into the message editor and save it. Hosted projects use the Dashboard template; the repository copy keeps the design version-controlled.

After changing the function or `ALLOWED_ORIGIN`, redeploy:

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase secrets set ALLOWED_ORIGIN=http://localhost:5173
npx supabase functions deploy manage-staff-user
```

Previously generated emails retain their old redirect. Delete the unused pending user or send a fresh invitation after deployment and URL configuration.

The implemented function supports secure Recruiter/Employee invitations and account activation/deactivation. Role changes, onboarding task creation, candidate OTP and recruitment modules remain later increments tracked in `SYSTEM_ROADMAP.md`.

## Invitation email on the Supabase free plan

The branded file at `supabase/templates/invite.html` is optional. Free hosted projects using Supabase's default SMTP may be required to use the standard Supabase email template. This does not prevent invitation acceptance or Recruitment System's branded callback/password screens.

The default SMTP service is intended only for development: it sends only to authorized project-team addresses and is heavily rate-limited. Add test recipients as organization team members, or configure a custom SMTP provider before inviting real Recruiters and Employees. Regardless of the email template, configure Authentication → URL Configuration with Site URL `http://localhost:5173` and allow `http://localhost:5173/auth/callback?next=/set-password`.

By default, `manage-staff-user` therefore uses free-plan-safe manual delivery. It creates the Auth user and staff profile, then returns a single-use setup link only to the authorized HR caller. Recruitment System displays the link once for HR to copy and share privately. The link is not written to audit logs.

After configuring production custom SMTP, switch to direct email delivery with:

```powershell
npx supabase secrets set INVITATION_MODE=email
npx supabase functions deploy manage-staff-user
```

To return to manual setup links, remove/change the secret so its value is not `email`, then redeploy the function.
