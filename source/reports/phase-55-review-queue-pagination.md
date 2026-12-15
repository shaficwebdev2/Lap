# Phase 55 — Review queue pagination and discovery

Date: 12 December 2026

## Problem

The original review API returned only the newest 50 shipments and marked the response as truncated. The browser had no way to find older shipments. This could hide work from staff and undermine the requirement that no shipment is silently missed.

## Implementation

- Added server-side pagination with a maximum page size of 50 and a bounded offset window. Invalid page numbers, page sizes, search lengths and queue states are rejected.
- Added exact filtered counts and page navigation metadata.
- Added deterministic ordering by `updated_at DESC, id DESC` so equal timestamps do not produce arbitrary ordering.
- Added optional state filtering against the six existing active review states.
- Added literal `display_reference` search; PostgREST pattern metacharacters `%`, `_` and backslash are escaped rather than treated as user-supplied wildcards.
- Kept the query tenant-scoped and permission-gated through the authenticated user client.
- Added browser search/status controls and Previous/Next controls. Changing tenants or applying filters resets the page to page 1.
- Updated the API and README documentation. No schema change was required.

## Verification

- A 73-shipment regression fixture proves page 1 returns 50 and page 2 returns the remaining 23 with correct total/page navigation metadata.
- A literal search fixture includes `%` and `_` and verifies those characters match as literal reference characters.
- Invalid page, page-size and state inputs are rejected.
- Existing permission-denial and tenant-scoping tests remain passing.
- Full suite: 379 passed, 0 failed, 1 skipped (at the Phase 55 checkpoint; Phase 56 full-suite result is 380 passed, 0 failed, 1 skipped) (external Certificate of Origin benchmark PDF unavailable).
- `npm run check`: passed.

## Remaining limitations / follow-up

- Offset pagination is intentionally bounded to the first 100,001 records. If a tenant's active review queue grows beyond that, the next stage should use a stable keyset cursor based on `(updated_at, id)` and an appropriate database index, with tests for concurrent inserts/updates between pages.
- Exact counts can be more expensive on large tenants. Measure query plans and latency with representative data before scaling; do not remove counts without providing reliable navigation semantics.
- No live browser or populated Supabase performance test was run in this phase.
