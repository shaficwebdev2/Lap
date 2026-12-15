# Phase 121 — Platform Processing Monitoring

Date: 2026-12-15

## Delivered

- Replaced the platform processing-console placeholder with read-only persisted queue metrics.
- Added a platform processing endpoint restricted to active platform owners and administrators; support and analyst roles cannot access it.
- Reports exact job counts by queued, leased, succeeded, retry-wait, dead-letter and cancelled states.
- Reports expired leases, the oldest queued job timestamp, and the latest 20 job state/stage/attempt/error-code records.
- Reports intake receipt counts by lifecycle state when the receipt schema is available; missing/unapplied receipt schema is represented as unavailable rather than zero.
- Does not return tenant IDs, shipment IDs, document content, payloads, storage keys, or secrets in the processing activity view.
- Clearly distinguishes persisted queue state from actual worker execution. The API does not claim that a separate worker is online or that OCR/delivery succeeded.
- Added manual refresh and safe empty/error states in the platform-admin UI.

## Verification

- Tests cover role restrictions, queue counts, expired leases, receipt-state availability, worker-verification boundary, UI rendering and server route dispatch.
- Focused platform-observability tests: 7 passed, 0 failed.

## Not performed

- No worker was provisioned or deployed; no recurring-cost service was created.
- No scanner endpoint or provider credentials were configured.
- No live database mutation or deployment was performed.

## Release gates

- Verify the endpoint against the current live database after the relevant migrations are reconciled and applied safely.
- Compare queue metrics with Render worker logs once a worker is separately approved and deployed.
- Exercise retry, expired lease, dead-letter recovery and crash-recovery workflows in a controlled environment.
