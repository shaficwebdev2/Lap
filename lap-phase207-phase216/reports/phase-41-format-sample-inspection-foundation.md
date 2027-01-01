# Phase 41 — Format sample inspection foundation

## Implemented in this increment

- Added `src/core/format-sample-inspection.mjs` as a dependency-free byte-level inspector for onboarding samples.
- Supports CSV, XML, XSD, PDF, PNG, JPEG, TIFF, WebP, XLSX, DOCX and plain text extensions.
- Uses file signatures for PDF and image types; verifies UTF-8 text for CSV/XML/XSD/TXT; does not trust the supplied browser MIME type.
- Computes SHA-256 over the exact uploaded bytes and returns immutable inspection metadata.
- Routes CSV/XLSX/XML/XSD to structural processing; PDF to text extraction followed by OCR only when required; images to OCR.
- Rejects unsupported extensions, empty files, unsafe filenames, content/type conflicts, malformed text, oversized files, excessive CSV rows, and XML DTD/entity declarations.
- Identifies XLSX/DOCX ZIP containers but marks them `quarantined_pending_archive_inspection`. They must not be parsed or passed to downstream processing until Phase 42 validates archive entries, decompressed sizes, compression ratios, duplicate paths, traversal, required Office package parts and macros/external relationships.
- Added six focused tests and included the new module/tests in `npm run check`.

## Security and correctness notes

- This is a validation primitive, not yet an upload endpoint, durable sample registry, onboarding session API, queue producer or worker.
- No source file is stored or processed by this module.
- A successful basic inspection is not a malware scan and does not prove that a document is semantically valid.
- XML parsing must still use a parser configured to prohibit external entity resolution and network access. The DTD/entity check here is an early rejection guard, not a substitute for a hardened XML parser.
- Office archive validation is intentionally not claimed complete in this increment.
- AI interpretation, mapping suggestions and profile publication are not part of this phase increment. No AI suggestion can publish a profile without the existing human review/approval process.

## Verification

- Focused tests: 6 passed, 0 failed.
- `npm run check`: passed.
- Full test suite: 265 passed, 1 failed. The sole failure is an existing dataset-dependent certificate-of-origin test that expects `/mnt/data/next-logistics/dataset/logistics_test_dataset_clean/11_certificates_and_permits/certificate_of_origin_cargolint.pdf`, which is not present in this runtime. This is an environment fixture gap, not a failure in the new module.

## Remaining Phase 41 work

1. Inspect live database migration history and existing storage policies before adding any schema.
2. Add tenant-scoped format-onboarding sessions, sample registry, durable analysis jobs, idempotency and audit records.
3. Add private storage handling with immutable content-addressed sample objects and strict tenant scoping.
4. Add permission-gated API endpoints using the existing authenticated tenant-permission pattern.
5. Add a worker claim/lease/finalization path that reuses the existing jobs infrastructure without colliding with current stages.
6. Add cross-tenant, retry, duplicate-upload, lifecycle and storage-isolation tests.

## Live Supabase inspection (read-only, 2026-12-10)

- Project `logistics-automation-dev` (`luwkgniqmyqrktjubdwi`) reports `ACTIVE_HEALTHY` on PostgreSQL 17.12.
- Live migration history currently ends at `phase_32_notification_privacy_and_expiry`; the Phase 35, 36 and 37 migrations present in this codebase are not recorded as applied.
- The live schema query found `jobs`, `audit_events` and `tenant_output_profiles`, but did not find `tenant_operational_profiles`, `tenant_onboarding_steps` or `tenant_output_profile_preview_runs`.
- Existing private buckets observed: `shipment-documents` (50 MiB), `shipment-outputs` (50 MiB), and `shipment-schemas` (5 MiB). No format-sample bucket was observed.
- No live database mutation was made. The next database integration must reconcile and apply the missing prerequisite migrations in a controlled order before any Phase 41 migration can safely depend on their objects. Do not apply Phase 41 tables or API code against an assumed schema state.
