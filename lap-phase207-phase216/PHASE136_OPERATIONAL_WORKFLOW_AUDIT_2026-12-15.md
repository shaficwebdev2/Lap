# Phase 136 — Operational Workflow Audit and Repairs

Date: 2026-12-15  
Baseline: Phase 135 security-audit codebase.  
Scope: manual/provider intake, worker hand-off, malware scanning and quarantine, document extraction, human review, validation, approval, CSV/XML generation and output download.

## 1. What was read

Audited the actual source implementation and its existing tests across:

- `src/http/manual-upload.mjs`, `src/services/manual-upload.mjs`, `src/services/intake-orchestrator.mjs`
- `src/services/intake-worker.mjs`, `src/services/document-processing-worker.mjs`, `src/worker.mjs`
- `src/services/document-security.mjs`, `src/providers/file-scanner.mjs`, `src/providers/clamav-scanner.mjs`
- `src/services/review-workspace.mjs`, review API handlers and `public/review.html` / `public/review.js`
- `src/services/output-generation.mjs`, `src/http/output-api.mjs`, XSD validation and CSV/XML generators
- Existing provider intake, worker, scanner, review, validation, output, XSD and browser-action tests.

## 2. Operational workflow findings

### Intake and durable hand-off

- Manual upload checks authenticated tenant membership before reading the request body.
- Upload capacity is reserved and bounded; the API returns `202` and leaves completion to the durable worker queue.
- Manual uploads use idempotency keys and are routed through the same intake pipeline as provider-originated documents.
- Provider webhooks register metadata and queue asynchronous processing rather than downloading documents inside webhook requests.

### Security scan and quarantine

- The worker defaults to requiring a scanner. Missing scanner configuration fails the intake job rather than bypassing scanning.
- Original file bytes are hashed and stored under immutable tenant-scoped object keys.
- Security scan records are bound to the document version and exact SHA-256 digest.
- Only a clean scan is eligible for automatic release. Infected, unsupported or failed scans create quarantine exceptions.
- OCR processing checks for a clean, released scan matching the exact document-version digest before processing.

### Extraction and human review

- Supported deterministic extractors cover bills of lading, commercial invoices, packing lists, cargo manifests, delivery orders and certificates of origin.
- Extraction results remain `needs_review`; automated extraction is not treated as human approval.
- Non-English or mixed-language material is held for supervisor review.
- The company review interface presents original documents, extracted fields, conflicts, validation issues and decision history, with actions connected to API routes.

### Approval and output

- Output generation requires an approved shipment and approval bound to the exact current immutable revision/hash.
- The validation run must match that same revision; unresolved blocker validation issues and blocker conflicts prevent output generation.
- ASYCUDA XML requires an active, published tenant profile and tenant-scoped XSD schema; schema hashes/dependencies are checked and XML is validated before storage.
- Output downloads are permission-gated, tenant-scoped and use short-lived signed URLs.
- V1 remains download-only; no customs submission automation was added.

## 3. Defect found and repaired — fail-closed completeness for output blockers

The common output gate previously queried at most 2,000 validation issues and 500 open conflicts. A larger result could be silently truncated, allowing an unseen blocker to escape the pre-export check.

Repair:

- Validation issue query now fetches up to 2,001 rows and refuses output when more than 2,000 exist.
- Open conflict query now fetches up to 501 rows and refuses output when more than 500 exist.
- Added explicit HTTP 409 mappings for both safety-limit errors.
- The checks run in the shared approved-revision loader, protecting both CSV and XML.
- No output is uploaded or recorded when either set exceeds its inspection ceiling.

## 4. Regression coverage added

Added `test/phase-136-operational-workflow-contracts.test.mjs` with nine cross-module contract checks covering manual upload ordering, durable queue hand-off, scanner-required defaults, quarantine before OCR, human-review-first extraction, exact-revision output gating, XSD validation-before-storage, tenant-scoped downloads, review UI action bindings and safe worker defaults.

Added two output API regression tests that create 2,001 validation issues and 501 conflicts respectively. Both assert HTTP 409 and verify that no output object is written.

## 5. Verification

- Baseline before Phase 136: 627 tests total, 626 passed, 0 failed, 1 skipped.
- Phase 136 adds 11 tests (9 workflow contracts + 2 truncation regression cases).
- Full-suite result and syntax-check result are recorded in the delivery manifest generated with this archive.
- The skipped Certificate of Origin benchmark still requires an external labelled/reference PDF dataset.

## 6. What remains unverified

This phase verifies source contracts and local tests. It does not constitute authenticated browser E2E or live operational acceptance. Still required:

- Real two-tenant intake, review and output execution against an authorized staging Supabase project.
- Live private Storage upload/download and cross-tenant signed URL denial tests.
- Deployed worker and private ClamAV health/scan verification.
- Actual Gmail, Microsoft Graph and Meta WhatsApp OAuth/webhook journeys.
- Labelled Ugandan documents and a ground-truth extraction benchmark.
- Uganda-accepted ASYCUDA XML examples/XSD/code lists and pilot-client CSV template acceptance.
- Load/concurrency, worker crash/retry and DB plus Storage restore drills.

No live Supabase data, Auth accounts, Storage objects, GitHub repository, Render service, provider credentials or paid resources were changed. No deployment was triggered.

## Status

**Phase 136 source workflow audit and repair complete. Live end-to-end operational acceptance remains a release gate.**
