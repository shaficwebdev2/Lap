# Phase 58 — reconciliation proposal lifecycle and conflict-safe operations

Date: 12 December 2026

## Status

**Source implementation complete; the connected development project records the migration as applied remotely under version `20261212190251` (local source filename version: `20261212131600`). Live PostgreSQL/Supabase and concurrency verification remain pending.** This is not a production-readiness claim.

## Implemented

- Added a durable, tenant-scoped lifecycle event ledger for reconciliation proposals. Events are append-only and protected against update/delete.
- Existing proposals are backfilled with an initial creation event and, when applicable, their historical accepted/rejected transition without inventing an actor.
- Added reason-required rejection and reopening RPCs. Both require the existing `reconciliation.accept` permission, lock the proposal row, enforce legal status transitions, increment a lifecycle version, write an immutable lifecycle event, and create a tenant audit event.
- Accepted proposals cannot be reopened. Rejected proposals can be reopened only with a reason. Rejection requires a reason and cannot silently overwrite an earlier rejection.
- Acceptance remains idempotent for an already accepted proposal, records its lifecycle transition, rechecks the Phase 57 immutable source snapshot, and locks non-manifest source documents in stable order before checking whether another proposal already linked them.
- Added authenticated tenant-scoped read access to lifecycle events and included event history in the proposal list response. Direct client writes remain revoked; mutations are service-role RPC operations behind user permission checks.
- Added HTTP reject/reopen endpoints with JSON content-type enforcement, an 8 KiB body cap, strict reason bounds and conflict/error mapping.

## Verification

- Targeted Phase 57/58 and reconciliation API tests: **15 passed, 0 failed**.
- Full suite: **391 total; 390 passed, 0 failed, 1 skipped**. The skipped Certificate of Origin benchmark still requires its external reference PDF.
- `npm run check`: passed.

## Not performed / remaining gates

- Do not reapply local migration `20261212131600_phase_58_reconciliation_lifecycle.sql` blindly; remote history records the equivalent migration name under version `20261212190251`. Compare live schema and function definitions before any replay or repair.
- No PostgreSQL execution, live RLS/ACL test, concurrent reject/reopen/accept race test, or transaction rollback test has been performed. Source-level migration assertions are not a substitute for database execution.
- No Render deployment or paid worker activation occurred.
- Phase 59–71 remain open. The system is not declared production-ready and no 99% accuracy/reliability claim is made.
