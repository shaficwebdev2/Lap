# Phase 34 — Company-specific XML and CSV output profiles

## Objective

Make client-specific XML and CSV output layouts configurable through a future admin dashboard rather than embedding client formatting rules in application code.

## Implemented

- CSV generation accepts `target_system` and `profile_key` query parameters.
- CSV generation loads the published profile for the exact tenant + target system + `custom` message type + profile key.
- A missing non-default CSV profile fails closed. It never silently falls back to another destination's mapping. Only the legacy `generic/default` CSV scope retains the built-in default columns when no published profile exists.
- Profile API discovery now returns grouped canonical field-path hints and supported profile scopes for an admin field picker.
- Profile-save validation separates CSV profiles from ASYCUDA XML profiles and prevents mixed CSV/XML mappings in a single profile.
- Profile-save request limit increased to 1 MiB for practical nested XML mapping definitions.
- Added admin dashboard integration guide with scope model, API routes, example payloads, publish workflow, XSD bundle upload contract, CSV generation contract, output history and security constraints.
- Added tests for per-destination CSV profile selection, missing-profile failure, malformed scopes, mixed profile rejection, field catalog discovery and saving a named company CSV layout.

## Multi-company and multi-layout behavior

Each customer company is a tenant. Profile records, schema storage keys and output records remain tenant-scoped. A company can define multiple CSV destinations/layouts using different `target_system` and/or `profile_key` values. XML profiles use `asycuda_world` plus a specific message type (`awmds`, `awbolds`, or `sad`) and a named profile key. Profile versions are immutable; publishing a new version affects only the exact scope.

## Database

No new database migration was needed. This phase uses the already deployed `review_save_output_profile_v3` and output provenance functions from Phase 27. Existing tenant scoping and `outputs.manage_profile` / `outputs.generate` permission checks remain in force.

## Verification

- `npm test`: 227 passed, 0 failed.
- `npm run check`: passed.
- Dataset verifier scripts were not rerun: this ZIP does not contain the external test dataset directory required by `LOGISTICS_TEST_DATASET_DIR`.
- No production ASYCUDA mapping was added. Accepted Uganda XML and the complete matching XSD bundle are still required.

## Dashboard implementation note

This phase delivers the backend API contract and integration documentation, not a finished visual admin dashboard. The future dashboard can consume `GET/PUT /api/v1/tenants/{tenant_id}/output-profile`, the XSD upload endpoints and the output generation endpoints. The browser must use the signed-in user's access token; it must never receive a Supabase service-role key.
