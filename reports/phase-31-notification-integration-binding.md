# Phase 31 — exact notification integration binding

## Implemented
- Every notification route pins an exact active integration ID, avoiding ambiguity when multiple accounts of the same provider are connected.
- Database route save checks tenant, integration, provider, channel and active status.
- Outbox claim returns the pinned integration ID; worker rechecks the same tenant/integration/provider/channel tuple before reading credentials.
- Disabling the selected integration disables its notification route.

## Verification
- Live Supabase migration `20261209064838` applied.
- `tenant_notification_routes.integration_id` is non-null and foreign-key constrained.
- Route/outbox RPC execution is granted to `service_role` only.
- Supabase security, performance and health checks returned no issues.
- Automated suite: 216 passed, 0 failed; `npm run check` passed.

## Operational limits
- No live route or recipient exists in the development project. Provider send tests use mocks; real provider delivery is not yet verified.
