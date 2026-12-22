# Phase 195 — Operational Exceptions and Recovery

## Source outcome
The existing exception lifecycle uses explicit states, permitted transitions, required reasons and audit events. The worker infrastructure includes leases, attempt history, bounded retries, dead-letter handling and heartbeat/capability reporting. Worker readiness degrades when required scanner or OCR capabilities are unavailable rather than claiming healthy processing.

## Verification

- `test/exception-workspace.test.mjs`
- `test/phase-137-worker-fail-closed.test.mjs`
- `test/document-processing-worker.test.mjs`
- `test/worker-heartbeat.test.mjs`
- `test/notification-outbox-worker.test.mjs`

## Remaining acceptance

Inject worker termination after claim, before storage, after storage, before receipt persistence and before completion. Verify lease expiry, no duplicate finalization, safe retry, dead-letter visibility, operator replay, alert delivery and reconciliation of orphaned records. Execute these against an isolated deployed worker and database; unit tests are not a substitute.
