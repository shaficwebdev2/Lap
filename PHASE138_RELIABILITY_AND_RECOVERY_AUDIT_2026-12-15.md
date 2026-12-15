# Phase 138 — Reliability, Security and Recovery Source Audit

Date: 15 December 2026  
Baseline: Phase 137 worker/integration audit archive.

## 1. Source areas inspected

- `src/core/retry-policy.mjs`, `src/infra/job-lease.mjs` and document-processing repository.
- Queue claim, reclaim and outbox lease functions in `20261212095102_phase_44_suspend_tenant_background_work.sql`.
- Worker lease heartbeats, retry/dead-letter behavior, member account recovery and notification outbox.
- Existing job attempt history and platform processing observability tests.

## 2. Source-level reliability findings

- Active leases are not claimable by another worker; expired leases can be reclaimed.
- Queue claims use `FOR UPDATE SKIP LOCKED`, tenant-active checks and max-attempt ceilings.
- Job mutations are compare-and-set on job ID, lease owner and unexpired lease.
- Retry delays use capped exponential backoff.
- Exhausted jobs transition to dead-letter and clear lease ownership/expiry.
- Document processing records attempt history; queue/job state remains the recovery authority if telemetry insertion fails.
- Notification outbox uses per-claim lease tokens, active tenant/integration routes and retry/dead-letter handling.

## 3. Regression coverage added

Added `test/phase-138-recovery-and-resilience.test.mjs` with six checks:

1. Active leases cannot be double-claimed; expired leases can be reclaimed.
2. Retry delay is exponential, capped and rejects invalid attempts.
3. Exhausted jobs are dead-lettered and lease fields are cleared.
4. A stale/reassigned worker cannot mutate a job.
5. Production queue claim SQL uses row locking, active-tenant checks, attempt ceilings and expired-lease recovery.
6. Notification outbox claims use unique lease tokens and require active tenants/integrations/routes.

## 4. Operational runbook added

Added `docs/PHASE138_BACKUP_RESTORE_AND_RECOVERY_RUNBOOK.md`. It defines the required database plus object-storage backup inventory, pre-migration checkpoint, isolated restore order, checksum/referential-integrity checks, queue recovery, two-tenant security acceptance and evidence record.

## 5. External recovery work remains open

No backup was available to restore and no authorized isolated recovery project was supplied. Therefore:

- No database or Storage restore was performed.
- No backup integrity or restore-time measurement is claimed.
- No RPO/RTO target is claimed.
- No load/concurrency or live crash-injection test was run.
- No production worker or live service was changed.

## Status

**Phase 138 source reliability audit and recovery runbook complete. Live load/failure tests and database plus object-storage restore drill remain release gates.**
