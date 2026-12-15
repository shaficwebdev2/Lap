# Phase 56 — Reconciliation processing-run freshness

Date: 12 December 2026

## Problem

The reconciliation workspace filtered processing runs using the status `completed`. The actual document-processing lifecycle persists `succeeded` and `needs_review` (with other states including `queued`, `running`, `failed`, and `cancelled`). Consequently, valid processed documents could be omitted from reconciliation entirely.

A second correctness risk existed: selecting only successful runs before choosing the latest run could allow an older successful extraction to be reused even when a newer attempt had failed, been cancelled, or was still running. That would make reconciliation operate on stale extraction data.

## Implementation

- Reconciliation now loads the newest processing attempt for each eligible document, ordered by descending `run_number`.
- It selects the newest attempt regardless of status, then admits only `succeeded` and `needs_review` as usable extraction outcomes.
- It deliberately does not fall back to an older successful run when the newest attempt is not eligible.
- Diagnostics now report `documentsWithoutEligibleLatestRun` so operators can distinguish documents that cannot yet participate in reconciliation.
- Existing exact-identifier matching, manifest handling, tenant scoping, review permissions, conflict proposals and explicit human acceptance remain unchanged.
- Added a regression test proving a newer failed attempt suppresses an older successful run.

## Verification

- Targeted reconciliation API and shipment reconciliation tests: 15 passed, 0 failed.
- `npm run check`: passed.
- Full suite: 380 passed, 0 failed, 1 skipped.
- The one skipped Certificate of Origin benchmark still requires its external reference PDF.
- No Supabase migration or live database change was required or applied. No Render worker was deployed or started.

## Remaining limitations

- This phase fixes run-status eligibility and stale-attempt fallback. It does not yet persist a complete immutable source-version snapshot on each proposal or atomically revalidate that snapshot at acceptance; that remains a required follow-up before reconciliation can be considered fully hardened against document-version changes.
- Two-tenant isolation, real provider journeys, OCR benchmark evidence, live browser E2E, load/failure testing, restore drills, leaked-password protection configuration and production deployment remain outstanding as recorded in the main roadmap.
