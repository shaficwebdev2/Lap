# Phase 57 — Immutable reconciliation source snapshots

Date: 12 December 2026

## Status

**Implemented in source; the connected development project records the migration as applied remotely under version `20261212190201` (local source filename version: `20261212130000`). Live schema/RLS/concurrency verification remains pending.** This phase does not claim production readiness.

## Changes

- Reconciliation now captures a versioned source snapshot for every document in a proposal: document version, exact document-version row, latest processing-run ID/number/status, the selected extraction fields and their review/confidence/validation metadata, and all supporting field-evidence records.
- Proposal identity now includes the source snapshot, so a new source revision or processing attempt produces a distinct proposal identity instead of silently reusing an older proposal.
- Added `source_snapshot` to reconciliation proposals and a database trigger that prevents later mutation of the stored snapshot.
- Replaced the proposal-creation RPC to require a version-1 snapshot whose document set matches the proposal's document IDs.
- Replaced the acceptance RPC so freshness is checked inside the same transaction before shipment creation. The check fails closed if a document version, latest run, extraction field, or evidence record is missing or changed.
- Added transaction-scoped per-document locking. Document-version updates and new processing-run inserts coordinate with acceptance so they cannot race through the freshness check.
- Old pending proposals without a version-1 snapshot are intentionally not accepted; operators must rerun reconciliation to create a verifiable proposal. Previously accepted proposals are not rewritten.
- The verifier is internal and executable only by `service_role`; browser roles do not receive direct execution permission.

## Changed files

- `src/services/reconciliation-workspace.mjs`
- `src/services/review-workspace.mjs`
- `src/http/reconciliation-api.mjs`
- `supabase/migrations/20261212130000_phase_57_reconciliation_source_snapshots.sql`
- `test/reconciliation-api.test.mjs`
- `test/phase-57-reconciliation-snapshot.test.mjs`
- `package.json`
- `reports/phase-57-reconciliation-source-snapshots.md`
- `reports/Logistics_Automation_Phase49_Spec_Gap_Analysis_and_Roadmap.md`
- `README.md`
- `BUILD_DELIVERY_MANIFEST.md`

## Verification

- Targeted reconciliation and Phase 57 tests: **11 passed, 0 failed**.
- Full suite: **387 tests; 386 passed, 0 failed, 1 skipped**. The skipped Certificate of Origin benchmark still requires its external reference PDF.
- `npm run check`: passed.
- SQL migration was reviewed and covered by source-level migration assertions. No PostgreSQL/Supabase integration execution was available in this source-only build, so SQL compilation, transaction/concurrency behavior and live ACL verification remain required before applying it.

## Not performed

- No Supabase migration was applied.
- No live database, tenant data, or production records were changed.
- No Render deployment or paid background worker activation occurred.
- No claim of 99% accuracy, zero lost documents, or production readiness is made.

## Remaining gates

1. Do not reapply the local migration blindly. Compare the live schema/function definitions with this migration, then run live stale-snapshot and concurrent-write tests after the later pending migrations are safely deployed.
2. Complete Phase 58 proposal lifecycle/conflict handling and the remaining Phase 59–71 processing, canonical model, confidence, document safety, intake/worker, review, approval, validation, exception and notification work.
3. Continue with the full two-tenant isolation, OCR/provider, browser E2E, load/failure, restore and final acceptance gates.
