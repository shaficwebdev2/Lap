# Repository root and dual-workspace deployment

**Deploy this directory as the repository root.** The production `Dockerfile`, `render.yaml`, `package.json`, `src/` and `public/` all live here. In Render, leave the service Root Directory empty (repository root) and use `./Dockerfile`; do not point the service at a legacy nested `code/` directory. The platform and company entry points are deliberately separate: `/admin` serves `public/admin.html`, and `/review` serves `public/review.html`. They use separate manifests and service workers (`/admin-manifest.webmanifest` + `/admin-sw.js`, and `/review-manifest.webmanifest` + `/review-sw.js`). Both workers keep authenticated pages and API responses network-only.

### Current addendum — Platform Owner Admin Application (Phases 103–113, 14 December 2026)

The separate `/admin` application now includes company onboarding/configuration, prospect CRM, the consent-bound Demo Centre, output-format onboarding, tenant-scoped integration controls, live metrics, aggregated audit and safe diagnostics. Phases 111–113 add a database-backed administrator registry with server-side role checks, an audited non-secret settings control plane with version rollback, and time-limited metadata-only support sessions. The customer `/review` app remains separate. The control-plane migration is applied to the development Supabase project; the source archive is not yet deployed to Render. Browser E2E, Auth hardening, scanner/worker, live provider verification and production acceptance remain open. See `PHASE104_110_PLATFORM_OWNER_ADMIN_ROADMAP.md` and `PHASE111_113_PLATFORM_ADMIN_CONTROL_PLANE_REPORT_2026-12-14.md`.

# Uganda Logistics Automation Platform — build workspace

Accuracy-first, multi-tenant shipment document intake and processing platform. This repository is being built incrementally against the existing Supabase project. Existing foundation tables are preserved; the migrations below add narrowly scoped functions, columns, indexes and security controls.

## Current build status

### Phase 102 + Platform Admin control-plane checkpoint — 14 December 2026
- Audited the full Phase 100 source tree across 372 archive files, 103 source files, 94 existing migrations and 91 test files.
- Fixed the shipment-review processing-status mismatch: review now displays fields from the newest valid `needs_review` or `succeeded` run and does not fall back to stale fields when the newest run failed or is still active.
- Corrected manual upload handoff: the HTTP request stores the original and leaves the attachment-ingest job queued. The worker must complete malware scanning, clean release, durable intake receipt verification and document materialization before completing that job. Phase 102 updates the attachment-claim RPC to claim manual events only after all attachments are stored.
- Added the missing `shipments.review` permission and a dedicated `supervisor` role. Supervisors inherit operational-manager permissions and receive the separate validation-blocker override permission; ordinary operations managers and company administrators do not. Direct Add User now allows the company administrator to appoint a supervisor.
- Latest local verification: **575 tests passed, 0 failed, 1 skipped**; `npm run check` passes. The skipped test requires the external Certificate of Origin benchmark PDF.
- The skipped test still requires the external Certificate of Origin benchmark PDF. These are source-level and mocked regression tests, not live end-to-end proof.
- Phases 59–102 and the Phase 111–113 control-plane migration are applied to the development Supabase project. Phase 111–113 tables/RPC grants were live-verified. The Phase 111–113 source archive is not yet deployed to Render; the live service remains on Phase 102 commit `471b78a739ed212606b41a896d147c11c4ba0e1f` with auto-deploy off.
- The background worker is still not deployed and private ClamAV is not configured. Do not enable processing or claim end-to-end readiness until the worker, scanner, live database/storage tests and recovery drills pass.


### Implemented foundations
- Dedicated `document_processing` job claim function, isolated from intake and mailbox-sync queues, with `FOR UPDATE SKIP LOCKED`, bounded leases, expired-lease recovery and dead-letter handling.
- Document-processing worker retrieves the immutable source object from the private bucket and independently verifies byte size and SHA-256 before processing.
- Digital PDF text extraction through Poppler `pdftotext` (bounded execution time and output size); CSV/XML UTF-8 extraction; scanned PDFs and images are safely routed to review when no OCR provider is configured; Google online OCR requests are split into bounded 15-page chunks (up to 500 pages total) when a PDF exceeds the per-request page limit.
- OCR provider contract validates bounded page-level output and confidence ranges. Google Document AI adapter uses a server-side service account, signed OAuth assertion, fixed Google token host, bounded API response, and in-memory token caching. The online OCR path enforces Google’s 40 MB request cap and 15-page per-request OCR processor cap. PDFs up to 500 pages are split with Poppler `pdfseparate`/`pdfunite`, OCRed sequentially, and original page numbers are restored; larger PDFs are held for review. Cargo-manifest table extraction currently requires digital PDF layout; OCR-only manifests are held for human review until OCR geometry/table segmentation is benchmarked. Delivery-order extraction is label-driven and conservative; multi-column layouts that do not expose unambiguous label/value pairs remain missing for human review. No provider confidence is treated as factual correctness; calibration remains disabled until benchmarked against labelled documents. PaddleOCR remains a future fallback adapter.
- Conservative document-type classification for Bills of Lading, commercial invoices, packing lists, certificates of origin, delivery orders and customs declarations. Ambiguous and unconfirmed language/type results go to human review.
- Versioned deterministic Bill of Lading field extraction (`bol-v1.0.0`) for Master/House type, B/L number, shipper, consignee, notify party, vessel/voyage, loading/receipt/discharge/delivery places, containers, package details, goods description, weights and measurement. It uses PDF layout columns for tabular fields, retains source snippets/page numbers and OCR geometry, and does not infer Master/House from a generic B/L title. Missing, unreadable and conflicting values remain explicit; legal prose is not promoted into a party name or identifier.
- Versioned deterministic delivery-order extraction (`delivery-order-v1.0.0`) for D/O number, issue date, B/L number, issuing carrier/agent, terminal/warehouse, vessel/voyage, consignee, release-to party, marks, packages, goods, gross weight, discharge port, delivery place, free-time/validity, signature date and container-shaped references. It records page/source evidence, does not infer absent values, does not claim ISO 6346 check-digit verification, and keeps all fields uncalibrated and review-required. The supplied delivery-order PDF is a blank template only, so its dataset check is a classification/layout smoke test, not an extraction-accuracy benchmark.
- Versioned deterministic packing-list/packing-slip extraction (`packing-list-v1.0.0`) for packing number/date, shipper/consignee, invoice and PO references, package totals, net/gross weights, volume, country of origin, container number, shipping marks and positional package rows. It handles wrapped rows and compact quantity/description layouts, retains source evidence, checks row weight sums against printed totals and raises warnings without rewriting source values. Every field remains uncalibrated and review-required.
- Versioned deterministic commercial-invoice extraction (`invoice-v1.0.0`) for invoice/credit-note number and type, vendor, recipient, dates, currency, subtotal, VAT treatment/rates/amounts, discount amount, total, payment terms, bank details and line items. It handles English/German/Swiss numeric separators, negative credit notes, multiple VAT rates, VAT-inclusive subtotals and arithmetic mismatch checks using integer cents. Conditional payment terms are not silently applied as discounts. It extracts line-item descriptions, quantities, unit prices and amounts from table/paragraph layouts, preserves VAT-inclusion treatment per item, and checks quantity × unit price using integer cents. Wrapped paragraph amounts are now handled in the synthetic invoice benchmark; lines without explicit quantity/unit price remain null. Human review remains mandatory.
- Atomic, tenant-scoped persistence of extracted candidates and field evidence through a `service_role`-only RPC. The transaction records extraction engine/schema versions and an audit event; retries are idempotent only when a SHA-256 digest of the complete canonical JSONB field-and-evidence payload matches; equal row counts alone are not accepted. Every machine-extracted field remains review-required.
- OCR page confidence is stored separately from factual correctness. It is explicitly a page-level proxy, not a field accuracy score; extraction confidence remains NULL/uncalibrated until benchmark calibration exists. Low OCR quality and conflicting candidates are flagged for human review.
- Atomic database completion of document-processing run plus document classification, restricted to `service_role`. Expired leases recover runs left in `running`, and active workers heartbeat long operations to avoid lease expiry.
- Tenant-first private object storage paths and immutable content-addressed document keys.
- File signature, extension, MIME, size, filename and SHA-256 inspection for PDF, JPEG, PNG, TIFF, WebP, CSV and XML.
- DOCX/XLSX format-onboarding samples now have a bounded, read-only ZIP/OOXML structural inspector with traversal, symlink, encryption, CRC, size, expansion-ratio, XML-entity, external-relationship and active-content checks. Office samples remain quarantined after inspection because this is not antivirus scanning; the general shipment intake/extraction pipeline does not yet consume Office files. XLS binary workbooks remain unsupported.
- Atomic intake registration for one provider event with 1–25 attachments and one processing job.
- Stable attachment ordering and strict idempotency: duplicate requests must match original event metadata and each attachment descriptor.
- Concurrent-safe job leases using `FOR UPDATE SKIP LOCKED`, bounded attempts, lease recovery, heartbeat, retry and dead-letter handling.
- Create-only private Storage uploads. If a retry finds an existing object, the server downloads and hashes it before accepting it as the same object; it never overwrites.
- Idempotent document materialization after storage: each inbound attachment becomes a tenant-scoped document, immutable version 1, initial document-processing run, and durable `document_processing` job. Repeated materialization verifies every immutable storage attribute rather than duplicating records.
- Authenticated manual upload endpoint, one file per request, maximum 50 MiB. It verifies the bearer token before reading the body, checks active tenant membership with the user's RLS-scoped client, provisions one manual integration per tenant, stores the original and leaves the intake job queued. The worker then scans/releases the exact original, records the durable intake receipt, materializes the document/version and queues document processing.
- Meta WhatsApp webhook route with GET challenge verification and POST HMAC-SHA256 verification against raw request bytes. It registers attachment metadata and returns without waiting for media download.
- Meta media download adapter with fixed HTTPS host allowlists, redirects rejected, timeouts and byte caps.
- Gmail Pub/Sub push authentication using Google's signed OIDC JWT; notifications are durably queued and processed by a worker. Gmail history pagination checkpoints progress between leases, and the encrypted mailbox cursor advances only after all discovered messages have been registered.
- Mailbox sync jobs are serialized per integration to prevent concurrent history cursor regression; duplicate notifications are idempotent.
- Microsoft Graph webhook validation and per-subscription `clientState` checks; notifications are queued durably, then a worker retrieves message metadata and registers attachments.
- Gmail and Microsoft Graph attachment metadata/download primitives. Tenant-authorized OAuth with PKCE, encrypted token storage, Gmail watch and Graph subscription creation/renewal are wired; real provider console setup and end-to-end notification delivery still require verification.
- Background attachment-ingest worker, restricted to the `attachment_ingest` stage; it does not consume future OCR/extraction/review jobs.
- AES-256-GCM integration credential envelope bound to tenant and integration IDs. Encrypted credentials are stored in a service-role-only table; no plaintext token is stored in `integrations`.
- Conservative validation/output gate: missing required fields and unresolved blockers prevent output; no field is guessed.
- Shipment review workspace (`/review`) with in-memory-only browser auth session, active-tenant selector, review queue, original PDF/image preview through 120-second signed URLs, field evidence and confidence display, human-decision history, conflict review, current-revision validation issues, and audit trail. The public page exposes only the Supabase anon/publishable key; the service-role key remains server-only.
- Review API is bearer-authenticated and tenant-permission checked. Field corrections create immutable shipment revisions and `shipment_field_decisions`; they never rewrite extracted-field candidates or original documents. Conflict resolution accepts only an actual candidate value and requires a reason. Missing-information holds atomically create an outbox event and audit event. The Phase 30 dispatcher sends through one explicitly enabled tenant route (Gmail, Microsoft Graph or an approved WhatsApp template), with leased retries and dead-letter handling. Supervisor blocker overrides require the existing `validation.override_blocker` permission, a reason, and an audit record. Approval is atomic and requires the shipment to be `ready_for_approval`, a validation run for the current revision, no unresolved blocker validation issues, and no open blocker conflicts. The current permission matrix grants blocker override to `operations_manager` and `company_admin`; there is not yet a separately named supervisor role. The `reviewer_approver` role was granted `documents.download` so reviewers can see the original source document in the review workspace.
- Review RPCs are `SECURITY DEFINER` with an empty search path, explicit tenant permission checks, and execute grants restricted to `service_role`; authenticated and anon roles cannot call them directly. New indexes support review/audit queries and enforce one approval per shipment revision.

### Not yet implemented / not yet proven
- Live Microsoft Graph/Gmail mailbox onboarding and provider webhook delivery remain unverified until real provider credentials, registered HTTPS endpoints and mailbox consent are configured.
- Live outbound notification delivery and provider-side retry/duplicate behavior remain unverified; no real customer message has been sent in development.
- Live Google Document AI credentials and processor configuration, asynchronous batch OCR for larger documents, PaddleOCR fallback, OCR table-cell extraction for scanned invoices, customs-declaration extraction, calibrated field-level confidence and pilot-specific validation rules. Deterministic reconciliation proposals are now persisted with source snapshots; live PostgreSQL/concurrency acceptance remains outstanding. See `reports/phase-6-shipment-reconciliation.md` and `reports/phase-7-review-workspace.md`.
- A verified Uganda ASYCUDA XML profile and complete matching schema package. The XML API remains locked until that evidence is supplied; CSV export is available after approval. V1 remains download-only; never submit automatically to ASYCUDA.
- Authenticated live Storage round-trip with a real tenant user, real Meta delivery/media download, email provider tests, concurrency/failure injection and the full supplied test dataset campaign. Current dataset checks cover three B/L samples, two packing-list samples, one blank delivery-order template, one certificate-of-origin sample, the 39-page digital cargo manifest (80 B/L entries), and the 200-document synthetic invoice benchmark; the 23-page scanned manifest has only been chunking-smoke-tested, with live OCR not executed. These are not production accuracy guarantees; see `reports/phase-3-document-extraction-benchmark.md`.
- Live end-to-end review workflow with a real tenant user and real shipment records. The review UI and APIs are built and the database RPCs/indexes are applied, but no real correction, conflict-resolution, blocker-override or approval transaction has been executed against a populated customer shipment. The current test suite is automated unit/integration-with-mocks coverage, not proof of production reliability. Google Document AI has a mocked signed-token/API test but no live cloud call yet.
- Live provider send verification for missing-information notifications. The dispatcher and route settings are implemented, but no real provider account or recipient has been configured in the development project.
- Production deployment and live browser verification. A package-lock file could not be generated in this build environment because the package registry request timed out; the direct Supabase JS dependency remains exactly pinned in `package.json`.

## API routes

### Health
`GET /healthz`

### Meta WhatsApp webhook
`GET|POST /webhooks/meta/whatsapp`

Configure Meta's callback URL to this route. Required environment variables: `META_APP_SECRET` and `META_WEBHOOK_VERIFY_TOKEN`. The integration row must be active with provider `meta_whatsapp`, channel `whatsapp`, and `external_account_ref` equal to the WhatsApp phone-number ID. Store the access token through the encrypted credential helper so the worker can resolve it.

### Gmail Pub/Sub push
`POST /webhooks/google/gmail`

Configure authenticated Pub/Sub push with the expected audience and service-account email in `GMAIL_PUBSUB_AUDIENCE` and `GMAIL_PUBSUB_SERVICE_ACCOUNT_EMAIL`. The active Gmail integration uses `external_account_ref` equal to the mailbox email address. Its encrypted credentials must include `accessToken` and the last successfully processed `historyId`. The cursor is advanced only after every discovered message has been registered.

### Microsoft Graph notifications
`GET|POST /webhooks/microsoft/graph`

Use this callback URL when creating a Graph subscription. The active integration stores the Graph `subscriptionId` in `graph_subscription_id`; `external_account_ref` remains the mailbox email address. Encrypted credentials include `accessToken` and the matching random `clientState`. The endpoint processes `created` message notifications; subscription creation and renewal are handled by OAuth connection and the background maintenance worker.

### Authenticated manual upload
`POST /api/v1/tenants/{tenant_uuid}/uploads`

Send one original file per request as the raw HTTP body. `Content-Length` is required, each file is capped at 50 MiB, and each API instance admits at most two uploads / 60 MiB of reserved in-flight bytes at once; excess requests receive HTTP 429 and can be retried with the same idempotency key:

```bash
curl -X POST "https://YOUR_API/api/v1/tenants/TENANT_UUID/uploads" \
  -H "Authorization: Bearer USER_ACCESS_TOKEN" \
  -H "Idempotency-Key: a-unique-client-request-id" \
  -H "X-File-Name: manifest.pdf" \
  -H "Content-Type: application/pdf" \
  --data-binary @manifest.pdf
```

Use a new idempotency key for a new upload and reuse the same key only when retrying the exact same file. The API rejects changed content under a reused key. One file per request keeps memory bounded and allows independent retries.

### Shipment review workspace

The review queue is tenant-scoped and supports bounded pagination (up to 50 records per page), status filtering, and literal shipment-reference search. Results are ordered by most recently updated, with shipment ID as a deterministic tie-breaker. The API returns the exact filtered count and page navigation metadata; the browser never assumes that the first page is the entire queue.

`GET /review`

Open the review page in a browser, sign in with a Supabase Auth email/password account, then select one of the user's active tenants. The browser talks directly to Supabase Auth using the public anon/publishable key and keeps access/refresh tokens in memory only (a reload requires signing in again). The page does not persist tokens in local storage or session storage.

Review API routes (all require `Authorization: Bearer USER_ACCESS_TOKEN`):

- `GET /api/v1/me/tenants` — active tenant memberships for the signed-in user.
- `GET /api/v1/tenants/{tenant_uuid}/review/permissions` — permissions granted to the signed-in user for that tenant; the UI hides actions the user cannot perform.
- `GET /api/v1/tenants/{tenant_uuid}/review/queue` — tenant-scoped, paginated shipments awaiting work with bounded page size, deterministic ordering and literal reference search.
- `GET /api/v1/tenants/{tenant_uuid}/shipments/{shipment_uuid}/review` — linked source documents, signed previews (only with `documents.download`), extraction candidates/evidence, current-revision validation issues, conflicts, human decisions and related audit events.
- `POST /api/v1/tenants/{tenant_uuid}/shipments/{shipment_uuid}/review/field-decisions` — record a correction or confirmation. Requires `review.correct`, expected revision, decision type and a reason. Optional source page and evidence excerpt must be supplied together.
- `POST /api/v1/tenants/{tenant_uuid}/shipments/{shipment_uuid}/review/conflicts/{conflict_uuid}/resolve` — resolve an open conflict by selecting one of its stored candidate values and supplying a reason. Requires `review.resolve_conflict`.
- `POST /api/v1/tenants/{tenant_uuid}/shipments/{shipment_uuid}/review/validation-issues/{issue_uuid}/override` — override only an unresolved blocker belonging to the current shipment revision. Requires `validation.override_blocker` and a reason.
- `POST /api/v1/tenants/{tenant_uuid}/shipments/{shipment_uuid}/review/request-information` — place a shipment on `needs_information`, create a durable outbox event and audit record. The outbox dispatcher sends only when the tenant has explicitly enabled a notification route.
- `POST /api/v1/tenants/{tenant_uuid}/shipments/{shipment_uuid}/review/approve` — approve the exact current revision only after current-revision validation and blocker checks pass. It does not generate or submit an ASYCUDA declaration.

Field corrections use optimistic concurrency: a stale `expected_revision` is rejected. Each correction, later-supplied field, not-applicable decision or conflict resolution creates a new immutable shipment revision and appends a decision record. The original extraction candidate and immutable source file remain unchanged. Signed document URLs expire after 120 seconds. JSON action bodies are capped at 16 KiB.

## Running locally

Node.js 22 or newer. The API can run without Poppler, but the document worker requires `pdftotext` from Poppler (`poppler-utils`); the included Debian-based Dockerfile installs it:

```bash
npm install
# On Debian/Ubuntu local machines: sudo apt-get install poppler-utils
cp .env.example .env
npm test
npm run check
# Optional supplied-dataset checks (some scripts use each environment variable)
LOGISTICS_TEST_DATASET_DIR=/path/to/logistics_test_dataset_clean npm run test:dataset:bol
LOGISTICS_TEST_DATASET_DIR=/path/to/logistics_test_dataset_clean npm run test:dataset:invoice
LOGISTICS_DATASET_DIR=/path/to/logistics_test_dataset_clean npm run test:dataset:packing-list
LOGISTICS_DATASET_DIR=/path/to/logistics_test_dataset_clean npm run test:dataset:manifest
LOGISTICS_DATASET_DIR=/path/to/logistics_test_dataset_clean npm run test:dataset:delivery-order
LOGISTICS_TEST_DATASET_DIR=/path/to/logistics_test_dataset_clean npm run test:dataset:certificate-of-origin
npm run start:api
```

Build the API container with `docker build -t logistics-automation .`. Run the API with `docker run --env-file .env -p 3000:3000 logistics-automation`. For the worker, run the same image with command `npm run start:worker` and the same server-only environment variables. Keep API and worker as separate services so webhook traffic does not compete with background processing.

Run the worker separately once provider credentials have been configured:

```bash
npm run start:worker
```

Generate `INTEGRATION_SECRET_ENCRYPTION_KEY` with `openssl rand -base64 32`. Back it up securely: losing this key makes encrypted provider credentials unrecoverable. Use the same key for the API and worker. Never commit `.env`, service-role keys, OAuth tokens or the encryption key.

## Supabase migrations

The active `supabase/migrations` directory contains the source migration history for the development project through Phase 111–113. Phases 59–102 and the Phase 111–113 control-plane migration are applied remotely. The connected development project has applied the migrations through Phase 111–113, including tenant onboarding/output-profile controls (35–37), format onboarding and platform lifecycle (41–44, 47–48), audit and direct-account controls (50–52), account-action recovery (53), reconciliation lifecycle (57–58), operational/demo modules (59–102), and the platform-admin control plane. Phase 46 invitations remain archived and were not applied because the approved workflow is direct administrator-created accounts. Migration-number gaps are intentional until their source artifacts are reconciled. The first eight foundation/authorization migration bodies were restored and the two historical storage migrations were reconstructed from the connected development project. They are not empty placeholders, but the complete migration chain has not yet passed a clean-install rehearsal on an isolated Supabase project. Do not run `supabase db reset` or use this repository on a fresh project until the full bootstrap and every later migration have been reviewed and tested end to end. See `supabase/migrations/README.md`, `docs/BUILD_STATUS_AND_REQUIRED_INPUTS.md` and the historical reconciliation report for the environment boundary.

The `shipment-documents` and `shipment-outputs` buckets are private; originals and generated outputs are stored separately. The document bucket has a 50 MiB object limit, and the output bucket has a 50 MiB limit with CSV/XML MIME allowlisting. Credential rows have RLS enabled and no authenticated/anon table privileges; only `service_role` can access them. Phase 7 RPCs are executable only by `service_role`; the server verifies the user's Supabase Auth token and the RPCs independently check the actor's tenant permission before mutating shipment state.

## Operational safety notes
- Supabase service-role credentials are server-only. Manual upload first authenticates the user and verifies active membership using a user-scoped client before the admin client is used.
- Provider webhook endpoints verify the provider and queue durable work; mailbox synchronization and media downloads run in workers, not in webhook request handlers.
- A failed partial intake is retryable. Original objects are immutable and reconciled by SHA-256 before a retry is accepted.
- Provider downloads are restricted to known HTTPS hosts, use bounded response sizes/timeouts, and reject redirects.
- OCR confidence must not be presented as factual correctness. The B/L extractor stores page-level OCR confidence as a proxy only, while calibrated extraction confidence remains NULL. Ambiguous/conflicting/non-English documents and all machine-extracted fields remain subject to human review.
- A shipment cannot be approved or exported until required fields and validation blockers are resolved and an authorized staff member approves it. Supervisor overrides require the `validation.override_blocker` permission, a reason and audit record; in the current role matrix, only the dedicated `supervisor` role receives that permission by default; ordinary operations managers and company administrators do not.
- Phase 7 review corrections create a new canonical shipment revision; they do not alter source files or machine extraction rows. The UI distinguishes OCR confidence from calibrated extraction correctness, which remains uncalibrated.
- A missing-information request is recorded in the outbox. The worker sends it only through the tenant’s explicitly enabled route; delivery is at-least-once and may duplicate after a provider/network timeout.

## Phases 8–12: validation, outputs, reconciliation, onboarding and OAuth refresh

### Tenant validation profiles
- `GET /api/v1/tenants/{tenant_uuid}/validation-profile` — list profiles (requires `validation.manage_profile`).
- `PUT /api/v1/tenants/{tenant_uuid}/validation-profile` — save a new profile version or update an existing one; set `publish: true` to activate it. A published profile must contain at least one enabled `required` rule.
- `POST /api/v1/tenants/{tenant_uuid}/shipments/{shipment_uuid}/review/validate` — run the published profile against the exact current shipment revision and persist the complete validation history.

Validation results are tied to a revision hash and profile version. Editing the shipment invalidates readiness and requires a fresh run. The supervisor override path only clears a current-revision blocker with a reason and audit event. The final override returns a shipment to approval readiness only when no other blocker or blocker conflict remains.

### Reconciliation proposals
- `POST /api/v1/tenants/{tenant_uuid}/reconciliation/run` — scan unlinked documents and create pending proposals using strong identifiers.
- `GET /api/v1/tenants/{tenant_uuid}/reconciliation/proposals` — list tenant proposals and linked document IDs.
- `POST /api/v1/tenants/{tenant_uuid}/reconciliation/proposals/{proposal_uuid}/accept` — explicitly accept a proposal and create a shipment. Requires `reconciliation.accept`.

The review page exposes the proposal workflow. Documents are not linked to a shipment until an authorized user accepts the proposal. The initial canonical shipment revision is empty; the extracted values remain on their source document runs and must be reviewed into the shipment record.

### CSV and XML outputs
- `GET /api/v1/tenants/{tenant_uuid}/shipments/{shipment_uuid}/outputs` — list generated outputs (requires `outputs.download`).
- `POST /api/v1/tenants/{tenant_uuid}/shipments/{shipment_uuid}/outputs/csv` — generate the default shipment-summary CSV after approval.
- `GET /api/v1/tenants/{tenant_uuid}/outputs/{output_uuid}/download` — obtain a 120-second signed download URL.
- `GET /api/v1/tenants/{tenant_uuid}/output-profile` and `PUT .../output-profile` — view/save versioned CSV/XML mappings (requires `outputs.manage_profile`).
- `POST /api/v1/tenants/{tenant_uuid}/output-profile/xsd` — validate and upload a self-contained XSD to private storage (max 5 MiB).
- `POST /api/v1/tenants/{tenant_uuid}/output-profile/xsd-bundle` — upload JSON containing `root_schema_path` and `files: [{ path, content_base64 }]`; validates local includes/imports, stores each file immutably, and writes a canonical SHA-256 manifest (max 50 files, 5 MiB per file, 20 MiB total). Profile saves now use `review_save_output_profile_v3` and carry `xsd_bundle_manifest_object_key`; XML outputs use `review_record_generated_output_v3` and persist both root-XSD and full-bundle digests.
- `POST .../outputs/xml` remains locked until a published profile includes the real Uganda XML mapping and matching XSD; once configured it validates with `xmllint --nonet` before storing the XML.

Generated files are stored in the private `shipment-outputs` bucket; uploaded schemas are stored separately in the private `shipment-schemas` bucket. The XSD uploader supports both a single self-contained schema and a multi-file local-dependency bundle. Bundle files are reconstructed from a tenant-scoped manifest and every file hash is rechecked before XML validation. Older Phase 26 XML RPC calls are blocked from emitting output from a bundle profile without bundle provenance. Output creation rechecks the current revision, approval, validation run, unresolved blockers and SHA-256 before recording the output. Nothing is submitted to ASYCUDA automatically.

### Tenant and staff onboarding
- `GET /api/v1/platform/me` — returns the signed-in user's own Auth UUID and whether the server allowlist enables platform administration.
- `POST /api/v1/platform/tenants` — platform-admin-only tenant creation. Body includes `name`, optional `slug`, `owner_email`, administrator-selected `owner_password` and an audit `reason`; the first company administrator is created directly.
- `GET /api/v1/tenants/{tenant_uuid}/members` — list staff and role assignments (requires `users.manage`).
- `POST /api/v1/tenants/{tenant_uuid}/members` — create an employee directly with `email`, administrator-selected `password` and optional `make_company_admin`. No invitation email is sent; credentials are handed over manually.
- `POST /api/v1/tenants/{tenant_uuid}/members/{membership_uuid}/deactivate` — revoke company membership, revoke Auth sessions and ban the Auth identity. Requires an audit reason.
- `POST /api/v1/tenants/{tenant_uuid}/members/{membership_uuid}/reactivate` — unban the Auth identity before restoring membership. Previous sessions remain revoked.
- `POST /api/v1/tenants/{tenant_uuid}/members/{membership_uuid}/password-reset` — company-admin-controlled password replacement. The password is sent only to the Supabase Auth Admin API and is never stored in application tables or audit metadata.
- `GET /api/v1/tenants/{tenant_uuid}/members/account-actions` — view account-operation status and recovery checkpoints (requires `users.manage`).
- `POST /api/v1/tenants/{tenant_uuid}/members/account-actions/reconcile` — manually check and recover stale operations for this company. The background worker also checks the global recovery queue every 60 seconds.

Set `PLATFORM_ADMIN_USER_IDS` on the server to a comma-separated allowlist of Supabase Auth user UUIDs. There is no invitation or employee self-service password-reset flow. Passwords must never appear in logs, audit records, analytics or error reports. If a reset is interrupted before the durable `password_updated` checkpoint, the system keeps the account banned and requires the company administrator to enter a new password; it never guesses whether a reset succeeded.


### Integration credential management
- `GET /api/v1/tenants/{tenant_uuid}/integrations` — list provider metadata only (requires `integrations.manage`).
- `POST /api/v1/tenants/{tenant_uuid}/integrations` — provision a Gmail, Microsoft Graph or Meta WhatsApp connection. Credentials are encrypted with AES-256-GCM before persistence and are never returned by list APIs.
- `DELETE /api/v1/tenants/{tenant_uuid}/integrations/{integration_uuid}` — remove stored credentials and disable the integration.

The review UI includes Gmail/Microsoft OAuth connect buttons, manual Meta credential provisioning, provider listing/disconnect and notification-route settings. Gmail/Microsoft OAuth uses PKCE and requests read plus send scopes; the mailbox owner must approve these scopes. Meta requires an access token, phone-number ID and WABA ID; expired Meta tokens must be replaced manually. Gmail/Graph push subscriptions are maintained by the worker. Live provider onboarding and delivery still require provider-console setup and testing.

### OAuth authorization and mailbox connection
- `POST /api/v1/tenants/{tenant_uuid}/integrations/oauth/gmail/start` and `/microsoft_graph/start` begin tenant-authorized OAuth authorization with one-time state and PKCE.
- Provider callbacks are `GET /oauth/callback/gmail` and `/oauth/callback/microsoft_graph`. They consume state once, exchange the authorization code, verify the mailbox identity, encrypt tokens at rest and activate the integration.
- Start requests are rate-limited per tenant/user/provider. OAuth secrets remain server-side. Gmail requests `gmail.readonly` plus `gmail.send`; Microsoft requests `Mail.Read` plus `Mail.Send` so an explicitly configured missing-information email route can send. Configure the exact HTTPS redirect URI in the Google/Microsoft developer console and the matching `GMAIL_OAUTH_REDIRECT_URI` / `MICROSOFT_OAUTH_REDIRECT_URI` environment variable.
- Gmail Pub/Sub watches and Microsoft Graph Inbox subscriptions are created during OAuth connection and renewed by the background worker. Configure the Pub/Sub topic/OIDC settings and publicly reachable Graph HTTPS notification URL; live provider delivery still requires testing.

### Missing-information notification routes and delivery
- `GET /api/v1/tenants/{tenant_uuid}/notification-route` — read the tenant's configured route (requires `integrations.manage`).
- `PUT /api/v1/tenants/{tenant_uuid}/notification-route` — pin an exact active integration and configure email or WhatsApp recipient/template details.
- Only one route is active per tenant. Email requires an active Gmail/Microsoft integration whose token contains send permission. WhatsApp requires an active Meta integration and a Meta-approved template with two text placeholders: shipment reference, requested information.
- The background worker claims missing-information outbox events with leases and retries; events remain pending when no route is enabled. Events older than 30 days are dead-lettered instead of being sent late. Delivery is at-least-once, not exactly-once.

### OAuth token refresh
Google and Microsoft refresh-token exchange is implemented with fixed provider token endpoints, bounded response/timeouts, token rotation persistence and a database lease so two worker processes do not refresh the same integration simultaneously. Initial OAuth authorization/consent, Gmail watch creation/renewal and Microsoft Graph subscription creation/renewal are connected; live provider configuration and end-to-end delivery remain to be tested. Meta tokens are not automatically refreshed; expired Meta credentials require reauthorization.

## Required provider environment variables

```dotenv
GMAIL_OAUTH_CLIENT_ID=
GMAIL_OAUTH_CLIENT_SECRET=
GMAIL_OAUTH_REDIRECT_URI=https://YOUR_API_HOST/oauth/callback/gmail
GMAIL_PUBSUB_TOPIC=projects/YOUR_GCP_PROJECT/topics/YOUR_GMAIL_TOPIC
GMAIL_PUBSUB_AUDIENCE=https://YOUR_API_HOST/webhooks/google/gmail
GMAIL_PUBSUB_SERVICE_ACCOUNT_EMAIL=YOUR_PUBSUB_PUSH_SERVICE_ACCOUNT_EMAIL
META_GRAPH_VERSION=v27.0
MICROSOFT_OAUTH_CLIENT_ID=
MICROSOFT_OAUTH_CLIENT_SECRET=
MICROSOFT_OAUTH_REDIRECT_URI=https://YOUR_API_HOST/oauth/callback/microsoft_graph
MICROSOFT_GRAPH_NOTIFICATION_URL=https://YOUR_API_HOST/webhooks/microsoft/graph
MICROSOFT_OAUTH_TENANT_ID=common
PLATFORM_ADMIN_USER_IDS=
PUBLIC_APP_URL=https://YOUR_DEPLOYED_APP_URL
```

Do not commit real values. Store provider secrets in the Render secret environment, not in browser code or the repository.

## Build checkpoint and completion inputs

See [`docs/BUILD_STATUS_AND_REQUIRED_INPUTS.md`](docs/BUILD_STATUS_AND_REQUIRED_INPUTS.md) for the complete implemented/not-implemented boundary and the exact documents, ASYCUDA samples/XSD, provider setup, client rules, compliance approvals and deployment details still required from the founder/client.

### Phases 13–17: database and output hardening
- Added supporting indexes for previously unindexed foreign keys identified by Supabase's performance advisor. The advisor no longer reports unindexed foreign keys; 51 unused-index notices remain expected because the development database has no tenant/shipment workload; reassess only after real usage.
- Added versioned tenant output profiles, CSV column mappings, XML mappings, a private `shipment-schemas` bucket and bounded XSD compilation/validation using `xmllint --nonet`.
- XML mapping supports namespace-qualified element/attribute names and repeated arrays. The actual mapping must still be derived from the client's accepted Uganda ASYCUDA sample and matching XSD.
- Cargo manifests may be linked to multiple shipments because one manifest can contain many B/L entries. Non-manifest documents are protected by transaction advisory locks during proposal acceptance to prevent concurrent double-linking.
- Validation and output profile version increments are serialized by locking the tenant row.

## Current Supabase advisor findings

- Security advisor: the two RLS-enabled integration secret/sync tables intentionally have no authenticated policies; they are service-role-only.
- Performance advisor: no unindexed foreign keys remain. Unused-index notices are not grounds for removal while the development database has no representative workload.

## Current build audit and ASYCUDA output design

- [End-to-end build audit (2026-12-09)](docs/audits/END_TO_END_AUDIT_2026-12-09.md)
- [Configurable ASYCUDA XML design and required Uganda contract](docs/audits/ASYCUDA_XML_CONFIGURATION_DESIGN.md)
- [Phase 25 message-type output profile implementation](docs/audits/PHASE25_OUTPUT_PROFILE_IMPLEMENTATION.md)
- [Phase 26 output provenance and XML mapping engine](docs/audits/PHASE26_OUTPUT_PROVENANCE.md)
- [Phase 27 XSD bundle integration](reports/phase-27-xsd-bundle-validation.md)

The source migration history is synchronized through Phase 26 with the connected development Supabase project. Phases 25 and 26 are applied and verified. The ASYCUDA fixtures included in the test dataset are non-Uganda learning samples and are not a production XML contract. XML generation remains human-reviewed and download-only; automatic ASYCUDA submission is out of scope for V1.

### XSD schema bundles

Phase 27 integrates multi-file XSD bundle upload, immutable tenant-scoped storage, manifest verification during XML generation, and bundle-digest output provenance. Its migration is applied and verified in the live development database. See `reports/phase-27-xsd-bundle-validation.md` for limits and remaining production checks.

## Company-specific XML and CSV output profiles

The output-profile API is designed for tenant-specific, versioned output configuration. Each company can have multiple CSV layouts for different receiving systems and separate XML mappings for each ASYCUDA message type. See [Admin dashboard integration](docs/ADMIN_OUTPUT_PROFILE_INTEGRATION.md) for the secured API contract, profile scopes, field catalog, upload/publish workflow, and request examples. XML mappings must be based on client-accepted XML and its exact XSD bundle; the examples are not claims of Uganda ASYCUDA compatibility.

## Company onboarding and configurable outputs

Phase 35 adds tenant-specific operational settings and a sequenced onboarding checklist with evidence summaries. Company administrators can configure supported document types, Master/House B/L support, country, timezone, currency and measurement units. Output profiles support arbitrary receiving-system identifiers, immutable version history, paginated history and restoration of an older configuration as a new published version. See `docs/COMPANY_ONBOARDING_AND_CONFIGURATION.md` for the API contract, safeguards and limitations.

## Phases 35–37: onboarding, controlled format changes and previews

The company admin dashboard now includes operational setup and a sequenced onboarding checklist. Output-format publication is draft-only until a different company administrator approves it. The exact draft must first pass a preview against a current shipment revision; XML previews are validated against the tenant's stored XSD bundle with network access disabled. Approval rechecks preview freshness and the active base version before atomically publishing a new immutable version. See `docs/COMPANY_ONBOARDING_AND_CONFIGURATION.md` and the phase reports for the workflow and remaining live-validation requirements.

## Format onboarding build status

The Phase 41 sample-inspection foundation is extended by Phases 47–49: tenant-scoped sample registration, private storage metadata, structural analysis, bounded DOCX/XLSX archive inspection, exact-label mapping suggestions and a platform-admin sample review panel. Office samples remain quarantined after parsing because no antivirus scanner is integrated; these tools do not certify malware-free files or field correctness.

## Format onboarding foundation (Phase 41)

The format-onboarding API is tenant-scoped and requires a bearer-authenticated user with `company.settings.manage` permission.

- `POST /api/v1/tenants/{tenantId}/format-onboarding` creates a sample-collection session. JSON: `{ "label": "Customer manifest format", "change_reason": "Optional format change reason" }`.
- `GET /api/v1/tenants/{tenantId}/format-onboarding` lists sessions for that tenant.
- `POST /api/v1/tenants/{tenantId}/format-onboarding/{sessionId}/samples` uploads one raw sample. Send the file bytes as the request body, set `Content-Type` to the declared media type and `X-File-Name` to the original filename.
- `GET /api/v1/tenants/{tenantId}/format-onboarding/{sessionId}/samples` lists registered samples.

Phase 41 migration: `20261211010000_phase_41_format_onboarding_foundation.sql`. It creates tenant-bound session/sample metadata tables with RLS enabled and no browser-role grants, plus a private `format-samples` bucket. Apply migrations in order only after reconciling the target database migration history; this project has earlier Phase 35–37 migration files that must be applied before Phase 41. Do not apply Phase 41 alone to a database missing its prerequisites.

Uploads are content-inspected and SHA-256-addressed. CSV/XML/XSD/text receive deterministic structure analysis; digital PDFs use bounded Poppler text extraction; scanned PDFs/images are held for OCR/manual review. DOCX/XLSX receive bounded structural inspection, but remain quarantined and are not passed to the general shipment processing pipeline. No AI inference is used for mapping.

### Format sample structural analysis (Phase 48)
Platform administrators can run deterministic structure-only analysis against CSV, XML, XSD, text, digital PDF, DOCX and XLSX samples. CSV reports schema shape and observed types without retaining cell values; XML reports nested source paths; digital PDF text extraction is bounded; Office archives are parsed under strict expansion and XML safeguards. Scanned PDFs/images remain in OCR/manual review. Office samples remain quarantined because structural inspection is not antivirus scanning. Exact-label mapping proposals are draft-only, conflict-aware and never auto-published. Analysis results are versioned, SHA-256 verified against private storage, bounded before persistence and audited. This feature does not validate customer output against Uganda ASYCUDA XSDs.


### Phase 49 — deeper format sample analysis and safe Office inspection

See [`reports/phase-49-format-sample-analysis-and-safe-office-inspection.md`](reports/phase-49-format-sample-analysis-and-safe-office-inspection.md). Phase 49 adds bounded DOCX/XLSX archive parsing, digital-PDF text analysis, richer CSV/XML structure, multi-sheet holds, formula-cell exclusions and an improved platform-admin sample review panel. Office files remain quarantined; no antivirus or Uganda ASYCUDA compatibility claim is made.

## Final handoff requirements

See [`docs/FINAL_HANDOFF_ACTIONS.md`](docs/FINAL_HANDOFF_ACTIONS.md) for the exact founder/client actions required to restore the database baseline, obtain Uganda ASYCUDA evidence, configure providers, approve malware/OCR controls, and safely proceed to a supervised pilot.

## Phase 57 — reconciliation source snapshots

Reconciliation proposals now carry a versioned snapshot of the exact document version, latest processing run, extracted fields and source evidence used to form the proposal. Acceptance rechecks that snapshot transactionally and fails closed if the source changed. See `reports/phase-57-reconciliation-source-snapshots.md` and migration `20261212130000_phase_57_reconciliation_source_snapshots.sql`. The migration is source-only and has not yet been applied to Supabase; live PostgreSQL/concurrency verification remains a required gate.


## Phase 58 — reconciliation proposal lifecycle

Proposal rejection and reopening now require recorded reasons; accepted proposals cannot be reopened. Lifecycle events are append-only, tenant-scoped and auditable. Proposal listing includes lifecycle history, and acceptance retains Phase 57 source freshness checks with stable-order document locking. See `reports/phase-58-reconciliation-lifecycle.md`. Migration `20261212131600_phase_58_reconciliation_lifecycle.sql` is source-only and still requires controlled Supabase/PostgreSQL execution and concurrency verification.

## Phases 59–71 — source implementation

The source implementation now covers multi-shipment manifest and MBL/HBL parent relationships, immutable field provenance, separately calibrated confidence and held-out evaluation, ClamAV-backed fail-closed document scanning/quarantine, durable intake receipts, worker retry/attempt history, the review and exception queues, reason-bound approval/rejection/correction, versioned validation rules, and opt-in missing-information reminders with delivery attempt records. See `docs/PHASES_59_TO_71_BUILD_NOTES.md` and migration `20261212140000_phases_59_to_71_foundations.sql`.

**Release status:** this migration is not yet applied to Supabase. Production intake requires a private ClamAV endpoint (`CLAMAV_HOST`); the worker defaults to fail-closed scanning. Calibration requires separate labelled calibration and held-out datasets, with at least 30 samples in a confidence bin before that bin is applied. The paid Render worker remains undeployed and must not be activated until controlled integrated tests are complete. No 99% accuracy/reliability claim is made without benchmark evidence.


## Prospect Demo Centre (Phases 78–89 source)

The platform-admin Prospect Demo Centre tracks prospects separately from production tenants. A prospect workspace is provisioned only after explicit permission is recorded; the workspace has its own UUID and storage prefix and no production `tenant_id`. Prospect uploads use the private `prospect-demo-documents` bucket and fail closed until a private malware scanner is configured. Only clean-scanned documents can receive a 60-second signed preview. Demo extraction jobs reuse the existing classifier/OCR/extractor code but write only demo-scoped records and always require human review. Human decisions are reasoned, append-only and revision-bound.

**Worker safety:** `ENABLE_DEMO_PROCESSING` defaults to `false`. Do not enable it or deploy a paid worker before Phases 90–99, the migration review, private scanner configuration, and final integrated acceptance are complete. Demo output previews and fresh-tenant conversion are implemented in source, but remain unreleased pending migration review, scanner configuration, worker deployment and live acceptance.


## Prospect Demo Centre — Phases 78–99

The platform-admin Prospect Demo Centre includes prospect CRM, explicit consent, isolated demo workspaces, private quarantined document storage, scanner-gated intake, a demo-scoped extraction/review pipeline, revision-bound human field decisions, prospect-specific watermarked CSV/XML previews, evidence-based reports, bounded quotas, lifecycle/legal hold/retention scheduling, fresh-tenant conversion, recovery and a final release-evidence gate. Demo outputs are previews only: no ASYCUDA submission, production shipment writes or live notifications are supported. Conversion creates a new production tenant and never copies prospect demo files. See `docs/PHASES_78_TO_99_BUILD_PLAN.md` and `docs/PHASES_90_TO_99_BUILD_NOTES.md`.

**Current limits:** `CLAMAV_HOST` is not configured privately; `ENABLE_DEMO_PROCESSING=false`; no paid Render worker is deployed. No real prospect benchmark or 99% accuracy claim exists. Auth leaked-password protection remains disabled. Browser E2E and production deployment verification are outstanding.

## Supabase remote deployment

The development project was rechecked on 14 December 2026. Remote versions `20261212190201` and `20261212190251` record Phases 57 and 58; the eight consolidated Phase 59–102 migrations and `20261214114119` Phase 111–113 control-plane migration are also applied. Their remote version identifiers are the deployment authority; do not replay them. The `prospect-demo-documents` bucket is present and private. Follow `SUPABASE_REMOTE_DEPLOYMENT_RUNBOOK.md` and run `supabase/verify_phases_57_99.sql` after deployment (the script also checks Phase 101–102 permissions and worker handoff). Never run `supabase db reset` against the remote project. Demo processing remains disabled by default.

## Phase 114 checkpoint — onboarding and review dashboard

Phase 114 adds evidence-led six-stage company onboarding in the platform admin workspace, a tenant-scoped onboarding dashboard in the company review app, live shipment review summary metrics and field-to-original-document navigation. Existing permission checks, ordered onboarding RPC gates and XML/CSV download-only V1 boundaries are preserved. See `PHASE114_ONBOARDING_AND_REVIEW_DASHBOARD_REPORT_2026-12-14.md` for scope, tests and remaining acceptance gates.
