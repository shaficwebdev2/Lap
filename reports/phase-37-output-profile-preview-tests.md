# Phase 37 — Pre-publication output profile previews

## Implemented

- Added preview service for tenant-scoped CSV and XML profile versions.
- CSV preview applies exact draft columns and required-field checks.
- XML preview loads tenant-scoped XSD files/bundles, verifies hashes and dependencies, generates XML and validates with xmllint `--nonet`.
- Added preview API using a current shipment revision; no shipment approval or output record is created.
- Added sample shipment selector and preview display in the output profile dashboard.
- Added preview-run metadata persistence with output hash, profile ID, shipment/revision, schema-validation result, pass/fail, error code and actor/time.
- Failed previews are recorded; they do not qualify for publication.
- Change-request submission now requires a successful preview of the exact immutable draft against a still-current shipment revision, tested within the last 14 days. Approval rechecks preview freshness, locks the test shipment/revision while publishing and records the exact preview-run ID used.

## Verification

- Added tests for successful CSV preview, failed required-field preview, XML schema validation and stale shipment revision rejection.
- Added API and migration invariant tests.
- Full suite and repository syntax checks are run before packaging.

## Limitations

- Preview uses one selected representative shipment. It is not an exhaustive test suite across all document combinations or receiving-system edge cases.
- No preview batch runner or automated golden-file comparison UI yet.
- Live database migration and real XSD/ASYCUDA preview remain pending; no Uganda compatibility is claimed.

## Final automated verification

- Full test suite: **260 passed, 0 failed**.
- `npm run check`: passed (JavaScript syntax checks).
- These checks ran locally against the source archive. They do not execute the new SQL migrations against the live Supabase database or verify external customer acceptance.
