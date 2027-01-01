# Phase 115 — Company Operations Workspace and Intake Inbox

**Baseline:** Phase 114 onboarding/review dashboard source archive  
**Build date:** 15 December 2026  
**Scope:** Local source changes only. No Git push, Render deployment, Supabase SQL, migration application, or production data mutation was performed.

## Delivered

### Company operations navigation
Added a dedicated, responsive company navigation with 11 areas:

1. Overview
2. Inbox
3. Shipments
4. Review
5. Missing information
6. Exceptions
7. Outputs
8. Reports & audit
9. Team
10. Integrations
11. Settings

The existing operational features are reused for the corresponding workspaces rather than duplicating their business logic. Navigation items for privileged administration areas are hidden when the signed-in user lacks the corresponding permission. Backend authorization remains authoritative.

### Live overview
The Overview page reads live counts from the existing paginated review-queue API for the six operational shipment states and reads the intake receipt count from the inbox API. It does not generate sample or fabricated operational metrics.

### Intake inbox
Added `GET /api/v1/tenants/:tenantId/inbox`.

- Requires the existing `shipments.read` tenant permission, not `audit.read`.
- Uses the server-side admin client only after the user and tenant permission checks.
- Every receipt query is explicitly constrained by `tenant_id`.
- Supports bounded pagination (maximum 50 rows per page) and validated receipt-state filtering.
- Returns operational receipt metadata only; no private storage keys, credentials, or document contents are exposed.
- UI displays channel, received time, attachment reference, provider event reference, state and last error code.

### Multi-file manual upload
- Supports selecting and uploading multiple files, one HTTP request per file.
- Enforces the existing 50 MiB per-file bound before upload.
- Calculates a SHA-256 fingerprint in the browser to identify the same selected file across retries.
- Gives each file a separate idempotency key.
- Tracks accepted files and skips them when retrying a partially failed batch, preventing duplicate submissions from a retry of the same selection.
- Shows per-file accepted/failed results and refreshes the queue/inbox after full success.
- Does not bypass the existing security scanning, quarantine, review or approval workflow.

## Files changed

- `public/review.html`
- `public/review.js`
- `public/review.css`
- `src/services/review-workspace.mjs`
- `src/http/review-api.mjs`
- `src/http/route-matches.mjs`
- `package.json`
- `test/manual-upload-ui.test.mjs`
- `test/tenant-intake-inbox.test.mjs` (new)
- `test/review-inbox-api.test.mjs` (new)
- `test/company-operations-shell.test.mjs` (new)
- This report

## Verification

- `npm test`: **588 total; 587 passed; 0 failed; 1 skipped**.
- Skipped test: Certificate of Origin external benchmark; external reference PDF dataset is not present.
- `npm run check`: **passed**, including syntax checks for the new source and test files.
- Focused inbox, authorization, navigation and upload tests: **8 passed**.
- HTML duplicate-ID scan: **no duplicate IDs**.

A headless Chromium smoke attempt timed out in this environment. No authenticated browser E2E was completed. Therefore, this report does not claim that every browser control has been exercised end-to-end.

## Not included / remaining release blockers

- No live browser test with an authenticated company account.
- No live test against the deployed Supabase schema; the new endpoint requires the Phase 59–71 `intake_receipts` table to exist in the target database.
- No worker deployment, private ClamAV scanner verification, or real mailbox/WhatsApp provider acceptance test.
- No real customer-document benchmark or calibrated correctness claim.
- No verified Uganda ASYCUDA schema/XSD and accepted XML output fixture.
- No adversarial two-tenant isolation test, load/failure test, or database plus object-storage restore drill.
- No GitHub push or Render deployment; deployed source and database state remain unverified.

**Release status remains blocked.** This phase improves the company frontend and exposes the intake receipts, but does not establish production readiness.
