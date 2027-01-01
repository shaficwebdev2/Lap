# Phase 52 — Company audit search and export

**Date:** 12 December 2026  
**Development project migrations applied:** `20261212100842_phase_52_company_audit_search_and_export`, `20261212101036_phase_52_audit_access_validation_hardening`

## Implemented

- Tenant-scoped audit indexes for descending time/id searches and actor/time filtering.
- Company audit search endpoint restricted by the tenant-scoped `audit.read` permission.
- Filters: date range, actor user ID, action substring, and object type; pagination up to 100 rows per page.
- Actor email resolution via Supabase Auth Admin API, in bounded batches.
- Company-admin audit workspace with technical details, request/correlation IDs, before/after hashes, reasons and metadata.
- CSV export with correct quoting, UTF-8 BOM, spreadsheet-formula neutralization, and metadata secret-key redaction.
- Multi-page PDF export generated without adding an unreviewed external dependency. PDF text is rendered using standard Helvetica; unsupported Unicode characters are normalized/replaced.
- Exports are capped at 5,000 records per request.
- Every search and export is recorded as `audit.searched` or `audit.exported` in the same tenant audit stream. The audit-access RPC verifies `audit.read` and is service-role-only.
- API performs permission checks before constructing the service-role client; service logic checks permission again.

## Live Supabase application and verification

- Both Phase 52 migrations are recorded in the live migration history.
- `review_record_audit_access(uuid,uuid,text,jsonb,integer,text)` exists and is executable only by `service_role`.
- `audit_events_tenant_created_id_idx` and `audit_events_tenant_actor_created_idx` are installed.
- The RPC rejects null/invalid actions, unsupported export formats, oversized filter JSON, and counts outside 0–5,000.
- No audit records were generated during development tests against the live database; API tests use isolated mocks.

## Automated checks

- Search permission enforcement and tenant filter coverage.
- Date, actor, action and export validation.
- Actor email resolution and metadata secret redaction.
- CSV escaping and formula-injection neutralization.
- PDF header, trailer, multipage structure, and `pdfinfo` validation (100 test records rendered as a valid six-page PDF).
- Search/export action logging and 5,000-row export cap.

Full suite at this checkpoint: **357 passed, 0 failed, 1 skipped**; `npm run check` passes. The skipped test still requires the external Certificate of Origin benchmark PDF.

## Limitations

- Browser end-to-end tests against real Auth users and tenant records have not been run; the connected development database currently has no operational tenant data.
- PDF uses standard Helvetica; Unicode glyphs outside the built-in encoding are normalized or replaced. CSV preserves UTF-8.
- Search supports a maximum page size of 100 and export a maximum of 5,000 events. Larger history exports require a background export job with durable object storage and expiry.
- Actor email resolution uses Auth Admin lookups; an unavailable/deleted Auth user appears by stable user ID instead.
