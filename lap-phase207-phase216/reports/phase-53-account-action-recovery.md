# Phase 53 — Account-action recovery and operations visibility

**Date:** 12 December 2026  
**Baseline:** Phase 52 codebase  
**Development Supabase project:** `logistics-automation-dev` (`luwkgniqmyqrktjubdwi`)  
**Migrations applied:** `20261212103641_phase_53_member_account_action_recovery`, `20261212103739_phase_53_member_account_recovery_worker`, `20261212103959_phase_53_expired_recovery_lease_reclaim`

## Implemented

1. Durable Auth checkpoints are recorded after the Auth operation is verified:
   - Deactivation: `ban_confirmed`.
   - Reactivation: `unban_confirmed`.
   - Password reset: `ban_confirmed` → `password_updated` → `unban_confirmed`.
2. Normal API workflows verify `auth.admin.getUserById(...).user.banned_until` after ban/unban operations.
3. An Auth API error does not cause the account-action row to be marked complete. It records a bounded error code and leaves the operation recoverable.
4. Database recovery claims are lease guarded and use `FOR UPDATE SKIP LOCKED`; only `service_role` can execute recovery RPCs.
5. Company administrators can inspect account-operation history and manually trigger a recovery check from the staff panel. Both API routes enforce `users.manage` before constructing a service-role client.
6. The Render worker now scans stale actions every 60 seconds using a service-only discovery RPC and processes them through the same lease-guarded recovery functions.
7. Recovery retries are bounded. After five failed attempts, the action is escalated to `manual_review_required` and remains visible to the company administrator.
8. All recovery outcomes create system audit events that retain the original administrator's identity, target employee, action type, checkpoint and outcome. No passwords or tokens are logged or stored.

## Password-reset safety

The new password is never persisted for recovery. If the worker finds an interrupted reset before the durable `password_updated` checkpoint, it re-applies/verifies the Auth ban and marks the action for administrator review. The company administrator must start a new password reset and enter a new password. If `password_updated` was durably recorded, the reconciler can safely finish the unban and close the operation.

Legacy rows are assigned `legacy_unknown` / `manual_review_required` because their external Auth progress cannot be reconstructed from the old schema. Deactivation/reactivation may be recovered only after checking the actual Auth state. A legacy password reset is never inferred to have succeeded.

## API additions

- `GET /api/v1/tenants/{tenant_uuid}/members/account-actions`
- `POST /api/v1/tenants/{tenant_uuid}/members/account-actions/reconcile`

## Supabase verification

- Both Phase 53 migration versions are present in live migration history.
- Recovery columns and lifecycle triggers exist.
- Recovery index exists.
- Five recovery RPCs exist; `authenticated` cannot execute them and `service_role` can.
- The stale-action discovery RPC returned zero rows. The development project currently contains zero account-action records, so no real Auth user was modified during verification.
- Supabase advisors continue to report only **Leaked Password Protection Disabled**.

## Automated verification

- **369 passed, 0 failed, 1 skipped**.
- `npm run check` passed.
- The one skipped test requires the external Certificate of Origin benchmark PDF.

## Not yet complete

- The updated Render worker has not been deployed; automatic recovery requires deployment.
- Real Supabase Auth lifecycle testing requires an authorized test user.
- Production deployment, two-tenant isolation, provider tests, malware scanning, OCR benchmarking, load testing and backup/restore remain outstanding.
