# Phases 90–99 — Prospect Demo Centre release controls

**Baseline:** Phases 78–89 source tree. **Status:** source implementation completed for the controls described below; Supabase migration and live integration remain unverified. **Date:** 12 December 2026.

## Phase 90 — Watermarked XML/CSV preview

- Added demo-specific, versioned output profiles. Profiles are scoped to a demo workspace and prospect, not a production tenant.
- CSV uses the existing deterministic CSV generator, including its spreadsheet-formula neutralization and option validation. Up to ten immutable profiles are permitted per demo workspace.
- XML uses the existing declarative XML mapping engine and offline XSD validator. The schema is uploaded to the private demo bucket under the demo workspace prefix, SHA-256 checked, and external schema references/DTD/entity declarations are rejected.
- A preview is possible only for a clean-scanned source document, active consent, current source hash, a `needs_review` extraction run and an explicit human decision for every extracted field.
- Output is watermarked `DEMO PREVIEW ONLY — NOT FOR CUSTOMS OR PRODUCTION`; preview content and source/output hashes are stored in append-only records.
- API response explicitly states `asycuda_submission=false`, `production_writes=false`, `notifications=false`. There is no demo submission or production-write route.
- Output profile verification is an explicit platform-admin attestation tied to a prospect sample/evidence reference. It is not URA certification or proof of ASYCUDA acceptance.

## Phase 91 — Evidence-based demo report

- Added report endpoint with document scan totals, processing run counts, latest human field-decision coverage, output-preview totals and recorded quota usage. Correctness rate and accuracy claim remain null.
- Correctness rate and accuracy claim are deliberately `null`. OCR/extraction confidence is not treated as correctness; verified ground-truth labels are still required.

## Phase 92 — Quotas and cost controls

- Added a singleton platform-managed quota policy with bounded document count, total bytes, OCR pages, processing jobs, output previews, runtime and hourly upload limits.
- Atomic database triggers reserve document/byte/job/preview/page quota in the same transaction as the corresponding insert/update. Failed storage writes release their reserved document/byte quota. Quarantined content continues to count against storage quota.
- Demo dashboard includes quota inspection/update controls. Defaults are deliberately bounded; no worker is deployed or activated by this build.

## Phase 93 — Lifecycle, legal hold and retention schedule

- Added reason-required pause/resume/close/expire actions and legal-hold protection. Closed/expired workspaces cannot be resumed; a legal hold blocks closure/expiry.
- Added a reasoned retention-review due date for closed/expired workspaces. This schedules review only; it does not delete originals. No permanent-delete API or automatic disposal is introduced.
- Added a bounded expiry maintenance RPC that leaves legal-hold workspaces untouched. It runs only as part of the demo worker path when that worker is explicitly enabled.

## Phase 94 — Explicit customer conversion

- Added an atomic conversion RPC that creates a fresh production tenant through the existing platform tenant-creation function, attaches an already-existing, confirmed, unlinked Auth user as the initial company administrator and requires a reason, marks the prospect converted and closes the demo workspace.
- No demo document or extraction is copied. The conversion RPC rejects requests that try to enable configuration/document transfer because separate, reviewed transfer workflows do not yet exist.

## Phase 95 — Isolation and release evidence matrix

- Added evidence ledger categories for DB/API/storage/signed-URL/job/cache/search/report/export isolation, recovery, end-to-end, security, privacy, operations, backup/restore, cost and release gates.
- Added a release-gate endpoint. Every required gate must have passing evidence and no blocked evidence. A recorded evidence row is not itself a live isolation test; live negative tests remain an external release dependency.

## Phase 96 — Recovery and reconciliation

- Pinned each prospect document, processing job/run and output preview to the exact consent record active when created. A later/changed consent cannot revive an older job or expose an older preview. Demo document, job and run identity/checksum/consent columns are immutable after creation.
- Added bounded expired-lease reclamation. A lease is retried only while workspace, exact consent snapshot and document scope remain active; revoked/expired work is cancelled, exhausted retries go to dead-letter, and every recovery is event-recorded.
- Added worker-side reconciliation for old pending upload reservations: re-download from private storage, verify exact byte size and SHA-256, rescan with the private scanner and finalize only from the scanner result. Missing/corrupt objects are marked failed, never marked clean.
- Added OCR page quotas and a maximum per-job runtime guard. Demo recovery runs only when `ENABLE_DEMO_PROCESSING=true`.

## Phases 97–99 — Acceptance, operational readiness and release gate

- Added evidence recording and a release gate that requires passed isolation, recovery, E2E, security, privacy, operations, backup/restore, cost and release evidence.
- The release gate always returns `worker_activation_authorized=false` and `live_asycuda_submission_authorized=false`. It does not deploy, turn on, or authorize a paid worker.
- Full E2E, labelled-data accuracy, live Supabase RLS/storage/signed URL, private scanner, worker crash/load, backup/restore and cost drills remain blocked until the external inputs are available.

## API surface added

- `GET|POST /api/v1/platform/demo-workspaces/{demoId}/output-profiles`
- `POST /api/v1/platform/demo-workspaces/{demoId}/documents/{documentId}/output-preview`
- `GET /api/v1/platform/demo-workspaces/{demoId}/output-previews/{previewId}`
- `GET /api/v1/platform/demo-workspaces/{demoId}/report`
- `POST /api/v1/platform/demo-workspaces/{demoId}/lifecycle`
- `POST /api/v1/platform/demo-workspaces/{demoId}/convert`
- `POST /api/v1/platform/demo-workspaces/{demoId}/release-evidence`
- `GET /api/v1/platform/demo-workspaces/{demoId}/release-gate`
- `GET|PATCH /api/v1/platform/demo-workspaces/{demoId}/quota-policy`

All routes require a bearer-authenticated user whose ID is in the server-only `PLATFORM_ADMIN_USER_IDS` allowlist.

## Verification and known limits

- New JS modules and dashboard script pass syntax checks; targeted phase-contract tests pass.
- SQL migration has not been executed against PostgreSQL/Supabase in this build. Static tests do not prove SQL validity or RLS/trigger behavior.
- Existing private bucket must already exist and be private; `CLAMAV_HOST` must point to a private scanner before uploads can pass scanning.
- XML XSD must be prospect-specific and local-only. No generic or invented Uganda ASYCUDA XML contract is supplied.
- No live prospect documents, labelled expected values, live XSD, verified CSV template or prospect approval evidence has been provided.
- No 99% accuracy/reliability claim is made. Phases 97–99 remain release-gated, not accepted for production.
