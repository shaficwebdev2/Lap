# Phase 211 — Phase 4 Demo Safety and Worker Recovery

## Changes

- Demo worker maintenance (expired-job reclaim, workspace expiry, ineligible-job cleanup, upload reconciliation and quota-policy lookup) is now best-effort. Failures are returned as `maintenance_warnings` and no longer prevent the durable job-claim operation. A claim failure remains fatal.
- Prospect consent withdrawal pauses associated demo workspaces and cancels queued, retrying and leased processing jobs in the same database transaction. Active runs are marked failed with a consent-withdrawal code.
- Worker start and heartbeat RPCs now re-check active, unexpired consent and the required scopes. A worker that loses consent cannot renew its lease or persist a result. Phase 213 adds automatic expiry cleanup for private page-image derivatives.
- Prospect consent forms default to a 14-day expiry and expose a direct withdrawal action for every active consent.
- Removed `.txt` from the Demo Centre file picker because it is not in the server's accepted upload contract.

## Verification

- Worker maintenance failure tests pass for both returned RPC errors and thrown exceptions; job claiming still occurs.
- Source contract tests cover same-transaction cancellation and consent-aware worker heartbeat/start gates.
- Full test suite and syntax checks are pending final verification.
- No migration was executed against a live or disposable database.
