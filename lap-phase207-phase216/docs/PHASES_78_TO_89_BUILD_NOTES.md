# Phases 78–89 — implementation notes

**Build baseline:** Phase 72–77 full source archive.  
**Scope:** platform-admin-owned Prospect Demo Centre.  
**Status:** source implementation and automated tests complete for the phases listed below; database migrations remain local and have not been applied to Supabase; live scanner, storage, worker and end-to-end checks remain open.

## Phase 78 — Prospect CRM data model

- Added platform-scoped prospect, notes and append-only activity event tables.
- Prospect lifecycle fields cover contact details, source, assignment, follow-up, pipeline status and closure reason.
- Database RPCs create/update prospects and notes transactionally with actor/time events.
- Pipeline transitions are constrained; a prospect cannot be marked converted through a simple status patch.
- No permanent-delete grant or route was added.

## Phase 79 — Prospect API

- Added platform-admin allowlist protection on the server using `PLATFORM_ADMIN_USER_IDS`.
- Added create, update, detail, notes, search and status-filter endpoints.
- Listing uses bounded keyset pagination with validated opaque cursors.
- Database operations use service-role RPCs after caller authentication and allowlist checks.

## Phase 80 — Admin dashboard

- Added Prospect Demo Centre to the existing Platform Admin Dashboard.
- Added create prospect, pipeline status, follow-up date, notes and activity history UI.
- Prospect records remain separate from production tenant records.

## Phase 81 — Consent

- Added a consent record with grantor identity/role, authority confirmation, method, exact wording snapshot/version, purpose, scopes, evidence reference, grant/expiry times and recorder.
- Processing/storage/display/retention scopes are mandatory before demo workspace creation.
- Consent withdrawal is reasoned and audited; it pauses associated active demo workspaces.
- UI asks the platform admin to capture the exact wording accepted by the prospect. This is a recordkeeping mechanism, not legal advice or a substitute for approved Uganda privacy wording.

## Phase 82 — Isolated demo workspace

- Added separate demo workspace identifiers and deterministic `demos/<workspace-id>/` storage prefixes.
- Demo workspaces have no production `tenant_id`.
- Provisioning checks active consent and a maximum 90-day expiry.
- Activation is a separate platform-admin action and verifies that the private demo bucket and required consent are present.

## Phase 83 — Private storage and document metadata

- Added private `prospect-demo-documents` bucket configuration.
- Added demo document metadata with SHA-256, byte size, media type, idempotency key, immutable storage path and scan state.
- Added append-only upload/scan events.
- No browser-role bucket access or ordinary delete path was added.

## Phase 84 — Safe upload and quarantine

- Added bounded one-file-per-request upload API, 50 MiB maximum, two concurrent uploads and 60 MiB in-flight memory reservation.
- Checks file signature, extension, declared media type, filename and UTF-8 text integrity; computes SHA-256.
- Storage path is generated server-side from the demo workspace/document IDs and hash.
- Upload fails closed if the private scanner is not configured. Clean scanner result is required before a document is marked clean; infected or scanner-error results remain quarantined.
- Clean documents are not automatically processed by the upload endpoint.

## Phase 85 — Safe document listing and preview

- Added consent- and workspace-gated document listing.
- Signed preview URL is issued only for a clean-scanned document in an active demo workspace with active consent.
- Signed URL lifetime is 60 seconds.
- Listing and preview issuance are audit-recorded before the response is returned.

## Phase 86 — Durable demo processing jobs

- Added demo-scoped processing jobs/runs, idempotency keys, bounded `SKIP LOCKED` claims, leases, heartbeat, bounded retry and dead-letter states.
- Job creation requires a ready workspace, active consent and clean-scanned document.
- Job/run records have no production `tenant_id`; no production shipment tables are written.

## Phase 87 — Real extraction pipeline adapter

- Exported the existing production document text/OCR extraction function and reused the existing classifier, language assessment and document-specific deterministic extractors.
- Added a demo processor that verifies workspace, consent, scan state, source hash and pinned processing profile before extraction.
- Persists a demo-only extraction payload and run metadata; fields remain `needs_review`.
- OCR confidence is not treated as field correctness; demo extraction remains uncalibrated until checked against verified labels.
- Added the demo batch to the existing worker source, but it is **disabled by default** (`ENABLE_DEMO_PROCESSING=false`). It must not be enabled or deployed before the full build and final integrated testing.

## Phase 88 — Demo review

- Added side-by-side original-document and extracted-field review endpoint/UI.
- Original preview uses a short-lived signed URL; field payload includes evidence snippets and confidence metadata.
- Opening review is audit-recorded; review is unavailable for unclean files, expired workspaces or withdrawn consent.

## Phase 89 — Human decisions

- Added append-only, revision-bound demo field decisions: confirm, correct or mark not applicable.
- Every decision requires a reason; corrected values must be supplied; fields must exist in the extraction payload.
- Optimistic revision check rejects stale edits instead of overwriting concurrent work.
- Decisions are separate from production shipment review and are actor-attributed/audited.

## Verification performed

- `npm run check`: passed.
- `npm test`: **516 passed, 0 failed, 1 skipped**.
- The skipped test still requires the external Certificate of Origin benchmark PDF.
- Added source tests for allowlist protection, API contracts, consent/workspace gates, upload scanner fail-closed behaviour, private storage paths, signed-preview TTL/auditing, idempotent jobs, hash verification, extraction reuse, revision conflicts and migration security contracts.

## Not yet verified / blocked externally

1. The new SQL migrations have not been executed against an isolated PostgreSQL database or applied to the live Supabase project.
2. The private ClamAV endpoint and `CLAMAV_HOST` are not configured/verified; demo uploads intentionally return a fail-closed response until this exists.
3. Demo processing jobs are queued by API but the demo processor is not wired into an active worker loop and no Render worker was deployed.
4. No real prospect documents or labelled expected values have been supplied; extraction accuracy is not measured.
5. No output profile/format preview is built yet; Phase 90 will require a verified demo XML/CSV format profile and explicit side-effect guards.
6. Browser E2E, live RLS/Storage, cross-demo isolation, restore, load and failure drills remain outstanding.

## Next work

Continue with Phase 90 output-preview safety and demo result summaries, then Phases 91–99 quotas, lifecycle/retention, fresh-tenant conversion, isolation, recovery, end-to-end acceptance, security/operations and release gates. See `PHASES_78_TO_99_BUILD_PLAN.md`.
