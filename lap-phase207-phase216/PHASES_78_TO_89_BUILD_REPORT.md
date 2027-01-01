# Build report — Phases 78–89

**Baseline archive:** Phase 72–77 full source tree, integrity checked before modification.  
**Implemented source phases:** 78–89.  
**Remaining planned phases:** 90–99.  
**Live deployment status:** not deployed; new migrations are local only.

## Main deliverables

- Platform-admin Prospect CRM and pipeline management.
- Explicit consent, scope/expiry and withdrawal lifecycle.
- Separate prospect demo workspaces, private storage and immutable file metadata.
- Bounded, idempotent, fail-closed upload and malware quarantine flow.
- Consent-gated listing and short-lived signed document preview.
- Durable demo processing jobs, leases, retries and demo-only processing runs.
- Reuse of the production classifier, language assessment, OCR/text extraction and deterministic document extractors.
- Demo side-by-side review and append-only, revision-bound human field decisions.
- Demo worker batch integrated into worker source but explicitly disabled by default.

## Source changes

- `supabase/migrations/20261212180000_phases_78_to_84_prospect_demo_foundation.sql`
- `supabase/migrations/20261212190000_phases_86_87_demo_processing.sql`
- `supabase/migrations/20261212193000_phases_88_89_demo_review_and_decisions.sql`
- `src/http/platform-prospects-api.mjs`
- `src/http/platform-demo-upload-api.mjs`
- `src/http/platform-demo-documents-api.mjs`
- `src/http/platform-demo-processing-api.mjs`
- `src/http/platform-demo-review-api.mjs`
- `src/services/demo-processing-worker.mjs`
- Platform Admin Dashboard updates in `public/review.html` and `public/review.js`.
- Detailed plan and implementation notes under `docs/`.

## Verification

- `npm run check`: PASS.
- `npm test`: **519 tests total, 518 passed, 0 failed, 1 skipped**.
- The skipped Certificate of Origin test still requires its external benchmark PDF.
- Tests cover authentication/allowlist, prospect lifecycle, consent/workspace guards, file validation, scanner fail-closed behaviour, private storage key scope, signed preview TTL/audit, job idempotency/leases, source hash checks, extraction reuse, and revision-bound decisions.

## Explicitly not claimed

- SQL migrations have not been applied to Supabase or verified on a clean isolated PostgreSQL instance.
- No live RLS, Storage policy, signed URL, ClamAV or provider test has been performed.
- `CLAMAV_HOST` is not configured/verified; prospect upload fails closed until private scanner configuration is available.
- `ENABLE_DEMO_PROCESSING=false`; no paid Render worker is deployed or activated.
- No real prospect sample dataset or labelled expected values has been supplied; no accuracy benchmark or 99% claim is made.
- Phases 90–99 are not implemented yet: output-preview guard, demo result reports, quotas/cost limits, lifecycle/retention/legal hold, fresh-tenant conversion, isolation tests, recovery, full E2E acceptance, security/operations and release gate.

## Safe next steps

1. Review all three migrations and test them on an isolated PostgreSQL/Supabase environment before any live apply.
2. Configure and verify the private scanner endpoint.
3. Continue Phase 90–99 source implementation before activating the demo worker.
4. Only after the complete build: controlled integration tests, cost review, restore drill and release approval.
