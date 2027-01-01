# Phase 115B — Company Outputs Register

**Date:** 15 December 2026  
**Baseline:** Phase 114 + Phase 115 company operations/inbox/multi-upload working copy  
**Scope:** tenant-wide generated-output register, tenant-scoped list API, permission-aware download actions.

## Delivered

- Added `GET /api/v1/tenants/:tenantId/outputs` with bounded pagination (1–50 rows per page; maximum page 10,000).
- Requires `shipments.read` before querying. Output rows are read through the authenticated tenant user client, explicitly filtered by `tenant_id`, and rely on existing RLS.
- Shipment reference resolution is a separate authenticated query, explicitly filtered by the same `tenant_id` and the page's shipment IDs.
- API response deliberately omits storage object keys. The UI does not expose raw bucket paths.
- Added an Outputs workspace register with creation time, shipment reference, format, profile/template version and abbreviated SHA-256 fingerprint.
- Shipment links open the corresponding shipment review.
- Download controls are shown only to users with `outputs.download`; the existing download API still enforces permission and issues a 120-second signed URL.
- Profile configuration remains separate and is shown only to users with `outputs.manage_profile`.
- No database migration was required; the existing `outputs` table and RLS are reused.

## Tests and checks

- Full test suite: **592 total; 591 passed; 0 failed; 1 skipped**.
- The skipped test requires the external Certificate of Origin benchmark PDF dataset.
- `npm run check`: passed.
- Added tests for tenant output listing, shipment reference resolution, pagination validation, and Outputs UI behavior.

## Not claimed / outstanding

- No authenticated browser E2E or real signed-download test has been performed in this increment.
- No live Supabase, GitHub or Render changes were made.
- This does not prove that a worker or malware scanner is deployed or healthy.
- The ASYCUDA XML output remains gated on a verified Uganda-specific accepted XML sample and matching schema bundle.
- Two-tenant adversarial isolation, load/failure testing, provider live tests and restore drills remain release gates.
