# Phases 59–71 source implementation report

**Build date:** 12 December 2026  
**Source baseline:** Phase 58 complete ZIP, which includes Phase 57 reconciliation snapshot work  
**Status:** Source implementation for Phases 59–71 complete. Live database, external scanner and production integration gates remain open.

## Phase-by-phase implementation

| Phase | Source implementation |
|---|---|
| 59 | Manifest and Master B/L parent documents may be linked to multiple shipment groups without merging distinct House B/Ls. Parent relationships are preserved during proposal creation/acceptance. Approval creates MBL/HBL records with source-document provenance and audit events. |
| 60 | Field provenance is persisted after field/evidence writes. It binds source document/version, processing run, field/candidate, evidence IDs, page/text/bounds, engine/version, profile version and digest. |
| 61 | Raw OCR confidence and raw field confidence remain separate. Calibration data and held-out evaluation are separated. Confidence bins require at least 30 calibration samples before application. Calibrated confidence is stored separately; quality score is only a review-routing signal. |
| 62 | Existing classification, digital extraction, OCR-provider and human-review pipeline remains integrated. MBL, HBL and parent MBL fields are extracted separately; parent-number labels no longer misclassify a House B/L as a Master B/L. |
| 63 | ClamAV INSTREAM adapter, bounded timeout/input, private endpoint validation, fail-closed scanning, scan event history, exact source-hash check, automated clean release, and quarantine exceptions are implemented. |
| 64 | Intake receipts are idempotent per tenant/provider/event/attachment and tied to immutable document version and SHA-256. Quarantine is a separate receipt state. |
| 65 | Intake and document-processing attempts are recorded; retry delay is capped exponential backoff; permanent scanner misconfiguration is dead-lettered. Worker leases and recovery remain in place. |
| 66 | Existing review queue search/status filters/pagination retained; tenant-scoped operational exception queue added. |
| 67 | Existing original-document and extracted-field side-by-side review retained with source evidence. |
| 68 | Revision-bound approval plus reason-required rejection/return-for-correction; immutable decision history and audit events. |
| 69 | Existing versioned tenant validation profiles retained; strict shipment identifier validation added. |
| 70 | Tenant-scoped exception create/list/transition APIs and UI; row locking, actor membership checks, reason-required transitions and audit history. |
| 71 | Tenant opt-in reminder policy, bounded scheduler, provider-acceptance gate, route-aware dispatch, non-recursive reminder events and delivery-attempt history. |

## Main files added or changed

- `supabase/migrations/20261212140000_phases_59_to_71_foundations.sql`
- `src/core/extraction-quality.mjs`
- `src/core/shipment-grouping.mjs`
- `src/core/field-provenance.mjs`
- `src/core/file-safety.mjs`
- `src/core/durable-intake.mjs`
- `src/core/retry-policy.mjs`
- `src/core/exception-lifecycle.mjs`
- `src/core/notification-schedule.mjs`
- `src/providers/file-scanner.mjs`
- `src/providers/clamav-scanner.mjs`
- `src/services/document-security.mjs`
- `src/services/evidence-quality.mjs`
- `src/services/intake-receipts.mjs`
- `src/services/reminder-scheduler.mjs`
- `src/services/exception-workspace.mjs`
- `src/http/review-api.mjs`
- `src/http/notification-api.mjs`
- `src/services/intake-worker.mjs`
- `src/services/document-processing-worker.mjs`
- `src/infra/document-processing-repository.mjs`
- `src/document-processing/bill-of-lading-extractor.mjs`
- `src/document-processing/shipment-reconciliation.mjs`
- `src/worker.mjs`
- `public/review.js` and `public/review.html`
- `.env.example`, `render.yaml`, tests and this documentation.

## Verification

- `npm run check`: passed.
- Full Node test suite: **435 total; 434 passed; 0 failed; 1 skipped**.
- Render Blueprint YAML parsed successfully with PyYAML; two services are declared. No Render deployment was performed.
- ZIP archive integrity is checked separately at packaging time.

The skipped test still requires the external Certificate of Origin reference PDF. No real customer benchmark was run in this build.

## Not done / release gates

1. The Phase 59–71 migration has not been applied to the live Supabase project. Reconcile migration history, review constraints and grants, back up, and apply only in a controlled window.
2. The private ClamAV endpoint is not provisioned. Production intake requires `CLAMAV_HOST`; `REQUIRE_DOCUMENT_SECURITY_SCAN` defaults to `true`. If no scanner is configured, intake fails closed rather than processing unscanned documents.
3. Calibration must use the user's labelled logistics dataset. Calibration rows (`heldOut=false`) and independent evaluation rows (`heldOut=true`) must be separate. At least 30 examples in the matching confidence bin are required before calibrated confidence is applied.
4. No live tenant-isolation, concurrent intake, scanner, retry/recovery, MBL/HBL approval, exception, reminder-provider, XML/CSV output or end-to-end tests were run against Supabase or external providers.
5. The Render worker remains undeployed and inactive. Do not activate the paid worker before the complete system and integrated tests are approved.
6. No 99% accuracy or reliability claim is supported by this source-only test run.
