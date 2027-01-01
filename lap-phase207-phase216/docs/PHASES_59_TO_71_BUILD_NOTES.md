# Logistics automation — Phases 59–71 source build notes

This document records the source implementation and the remaining release gates. It does not certify a live Supabase migration, deployed worker, OCR benchmark, or production accuracy rate.

## Phase 59 — Shipment grouping and MBL/HBL relationships
- Exact shared identifiers generate review proposals; proposal creation never auto-merges shipments.
- A multi-entry cargo manifest and a Master B/L are parent/reference documents. They can be linked to more than one distinct shipment group without unioning otherwise distinct House B/L shipments.
- House B/L documents remain single-shipment documents. A House B/L approval requires its parent Master B/L number and a linked parent Master B/L record.
- Approval materializes the MBL/HBL parent relationship with source-document provenance and audit events.
- Reconciliation proposal creation/acceptance retains Phase 57 immutable source-snapshot freshness checks and Phase 58 lifecycle history.

## Phase 60 — Canonical field provenance
- The processing worker persists field-level provenance after extracted fields and evidence are committed.
- Provenance records bind tenant, document, immutable document version, processing run, field, candidate, evidence IDs, source page/text/bounds, engine/version, profile version, and a SHA-256 digest.
- Provenance is append-only and visible only to users with the audit permission.

## Phase 61 — Extraction quality and confidence calibration
- Field quality scores are routing signals, not probabilities of factual correctness.
- OCR confidence and field confidence remain separate. Missing calibration, missing evidence, conflicts, validation blockers, and critical-field human confirmation route fields to review.
- Calibration and held-out evaluation datasets are separated. Calibration bins are computed by confidence interval and applied only when the matching bin has at least 30 independently labelled calibration examples; held-out rows are never used to fit the bins. Raw confidence remains stored separately from calibrated confidence. No accuracy claim is made without representative labelled data.

## Phase 62 — Classification, OCR and extraction pipeline
- Existing classification, digital text extraction, OCR provider integration, extraction evidence, and human review pipeline remain in place.
- Master B/L, House B/L and parent Master B/L fields are extracted separately. Master/House type detection no longer mistakes a parent `Master B/L No` label for a Master B/L document title.

## Phase 63 — File safety and quarantine
- Worker-side ClamAV INSTREAM adapter is implemented. It accepts only a private service hostname/IP configuration and has bounded input size, timeout, and fail-closed error handling.
- Original bytes are retained in private storage. Infected, unsupported, or scanner-error files are quarantined; processing is cancelled or blocked. Clean scans are released only after the source hash matches the immutable document version, with a system audit event.
- Production processing requires `CLAMAV_HOST`; the worker defaults to `REQUIRE_DOCUMENT_SECURITY_SCAN=true`. Do not set it to false in production.

## Phase 64 — Durable intake and deduplication
- Intake receipts are persisted per tenant/provider/event/attachment idempotency key and tied to the materialized document version and original SHA-256.
- A receipt is not treated as verified until its original version and checksum are known. Quarantine state is retained separately.

## Phase 65 — Worker orchestration and retries
- Document-processing and intake jobs record append-only attempt history.
- Retry delay is capped exponential backoff; permanent scanner misconfiguration is dead-lettered rather than retried indefinitely.
- Existing leased worker heartbeats and recovery remain authoritative. The worker is not deployed or activated by this source change.

## Phase 66 — Review workspace
- Existing review queue search, status filters, and pagination remain available.
- Operational exception queue is exposed separately from shipment review.

## Phase 67 — Side-by-side review
- Existing shipment review keeps original source documents and extracted fields side by side; evidence remains tied to page/source text.

## Phase 68 — Approval, rejection, correction and revision locking
- Approval remains revision-bound and blocked by unresolved blockers/conflicts.
- Reject and return-for-correction decisions require an explicit reason, bind to the immutable current revision hash, and create audit and decision-history records.
- No ASYCUDA submission is performed; approval does not submit anything to customs.

## Phase 69 — Validation engine
- Existing versioned tenant validation profiles remain the source of configurable validation rules.
- Added strict shipment-identifier rule support for B/L, MBL, HBL and related identifiers. Missing/invalid required values remain blockers according to the configured profile.

## Phase 70 — Exception management
- Tenant-scoped exception create/list/transition APIs and review UI are implemented.
- Transitions are row-locked, reason-required, tenant-membership checked, and atomically audited. Closed exceptions cannot be reopened; no permanent-delete path is added.

## Phase 71 — Notifications and reminders
- Missing-information reminders are opt-in and configurable by tenant administrator.
- A worker scheduler queues reminders only after the original notification was accepted by the provider, while the shipment remains on hold, and while a route is enabled. Reminder events do not recursively schedule further reminders.
- Notification delivery attempts are recorded separately from the outbox's retry state.

## Release gates still required
1. Review and apply the new migration only after reconciling the live Supabase migration history and taking a backup. It has not been applied to the live project.
2. Provision and configure the private ClamAV endpoint, then verify clean/infected/error paths against actual files.
3. Complete integrated tenant-isolation, concurrent intake, retry/recovery, quarantine, MBL/HBL, review, exception, notification, and output tests against a test Supabase project.
4. Do not deploy/activate the paid Render worker until the complete system build and final integrated test are approved.
5. Do not claim 99% accuracy or reliability until a representative, independently labelled benchmark demonstrates it.
