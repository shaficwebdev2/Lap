# Phase 194 — Shipment Lifecycle and Evidence-First Review

## Source outcome
The company register includes the complete operational state set, with bounded pagination and deterministic ordering. Shipment detail reads are tenant-scoped across shipment, current revision, linked documents, versions, processing runs, extracted fields and evidence. Review actions use permission checks and revision-aware database operations. Field decisions and evidence are designed to preserve source references; unresolved blockers/conflicts prevent ordinary approval; supervisor overrides require the appropriate permission and reason.

Phase 189 also protects the browser from stale asynchronous responses: independent request generations prevent an older queue/inbox/overview/output response from replacing a newer response, and tenant context changes invalidate pending reads.

## Verification

- `test/review-workspace.test.mjs`
- `test/phase-101-review-permission-supervisor.test.mjs`
- `test/phase-141-evidence-first-review.test.mjs`
- `test/review-request-ordering.test.mjs`
- `test/review-inbox-api.test.mjs`

## Remaining acceptance

Run a real browser journey with a representative shipment bundle. Test two reviewers editing the same revision, approval racing with a correction, document link changes, unresolved conflict handling, missing information, supervisor override and retry after a network interruption. Confirm every approval/output points to the exact revision and validation profile that was approved.
