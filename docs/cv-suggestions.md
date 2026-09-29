# Uploaded CV suggestions

HR selects an application, clicks **Suggest CV details**, reviews excerpts, and chooses **Use these details**. The editable evidence field is not overwritten until that explicit action. Changing applications clears the evidence, preview, and comparison result. Suggestions do not change an application stage or make employment decisions.

## Architecture and files

- `src/pages/hr/HRCandidateMatchPage.tsx`: selection, request state, draft preview, manual fallback, explicit acceptance and stale-response protection.
- `src/components/layout/dashboard-modern.css`: compact suggestion button and accessible, scrollable draft preview.
- `supabase/functions/suggest-cv-details/index.ts`: validates Auth and active HR role, resolves the application-specific private CV, extracts PDF text, calls Groq and returns reviewed source excerpts.
- `supabase/functions/suggest-cv-details/evidence.ts`: removes common identifiers and sensitive lines, bounds the source, and validates selected source IDs. Returned qualifications are source excerpts, not generated claims.
- `supabase/migrations/202609160005_cv_suggestions.sql`: metadata-only runs, service-only RPCs, atomic auditing, access rechecks, and 10 attempts per HR user per hour (including failed attempts).
- `tests/cv-suggestions.mjs`: isolated PostgreSQL authorization, privacy restrictions, cross-candidate denial, rate limiting and evidence validation.
- `tests/cv-suggestion-edge.test.ts`: synthetic PDF through the actual Edge handler with intercepted provider and storage calls.

The function uses [unpdf](https://github.com/unjs/unpdf) version 1.8.1 for server-side PDF text extraction. It accepts PDFs up to 10 MB, 10 pages and 40,000 extracted characters. Scanned, encrypted or unreadable PDFs require manual entry. OCR is not included.

## Security and data handling

CVs remain in the private `candidate-private` bucket. The client supplies only an application ID, never a storage path. Both the document and candidate must belong to that application. Anonymous users, other staff roles, withdrawn/completed applications and restricted candidate records are denied. Auth is checked inside the handler, so its gateway `verify_jwt` setting is false intentionally.

Common names, contact details, URLs and protected-trait lines are removed before the remaining text is sent to the configured Groq service. This is minimization, not guaranteed anonymization; HR must review excerpts. The provider chooses source line IDs only. Out-of-range IDs and malformed results are rejected. No CV text or suggested draft is written to run records or audit logs. Existing CV consent and retention rules continue to apply.

The new table has RLS and no direct client or service-role table access. Privileged RPCs recheck HR authorization and document access. Application/candidate records and recruitment decisions are unchanged by suggestions.

## Environment and deployment

No new frontend variables or provider credentials are required. The function reuses server secrets `GROQ_API_KEY`, `GROQ_MODEL`, `ALLOWED_ORIGIN` and Supabase-provided credentials. Never put service-role or provider keys in a `VITE_` variable. Both localhost spellings on port 5173 are allowed when the configured origin is the local development origin; other origins must match exactly.

Apply migration `202609160005_cv_suggestions.sql`, then deploy:

```powershell
npx supabase functions deploy suggest-cv-details --use-api
```

For the linked development project, only this feature migration was applied and registered; unrelated pending migrations were not replayed.

## Verification

```powershell
npm run test:cv-suggestions
deno test --node-modules-dir=none --allow-env tests/cv-suggestion-edge.test.ts
npm run build
npm run lint
```

Browser acceptance: select an application with a text PDF, request a suggestion, confirm existing text remains, discard or accept the draft, edit it, then compare. Verify an application without a CV shows a helpful error and manual entry remains available. Verify changing the selected application clears all previous evidence. Automated Edge and browser tests use synthetic data and mocked provider responses; they do not submit real candidate information or make hiring decisions.
