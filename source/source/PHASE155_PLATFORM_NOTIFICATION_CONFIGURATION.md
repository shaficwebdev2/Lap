# Lap — Phase 155 Platform Notification Configuration

**Build base:** Phase 154 Integration Boundary Hardening  
**Date:** 2026-12-16

## Implemented

1. Added a dedicated platform-admin API namespace for tenant notification settings:
   - `GET/PUT /api/v1/platform/tenants/:tenantId/notification-route`
   - `GET/PUT /api/v1/platform/tenants/:tenantId/notification-reminder-policy`
2. Every request authenticates the bearer token and resolves the caller through the server-side platform-admin allowlist/registry before accessing tenant-scoped settings.
3. Platform-admin notification operations do not require the platform administrator to be a member of the target tenant. Tenant ID is explicit in every route and database query/RPC.
4. Added outbound notification configuration to `/admin` → Integrations:
   - choose an existing tenant-bound active/inactive integration;
   - set the destination email or WhatsApp number;
   - configure WhatsApp template name and language;
   - enable/disable the route;
   - configure reminder enablement, interval and maximum reminders.
5. Existing provider send-scope and credential checks remain enforced before an enabled outbound route can be saved.
6. A disabled provider integration can still have its notification route explicitly disabled; it cannot be re-enabled for delivery until the provider integration is active and passes send-credential checks.
7. Customer `/review` notification-route reads now return only operational status (`enabled` and `channel`), not recipient PII, provider identity or integration IDs. Customer write endpoints remain blocked by Phase 154.
8. Added regression tests for platform-admin authorization, explicit tenant scope, no tenant-membership requirement, route dispatch, customer response minimization, and disabled-provider route shutdown.

## Verification

- `npm test`: **709 tests; 708 passed; 0 failed; 1 skipped**. The skipped test requires the external Certificate of Origin benchmark PDF.
- `npm run check`: **247 JavaScript files syntax-checked; 0 failed**.
- Focused platform-notification, notification-settings, customer-boundary and server-routing tests pass.

## Not verified / release gates

- No real provider send test was run. Email send scopes, WhatsApp template approval, provider delivery and retries remain external/live acceptance gates.
- No authenticated browser session was available for visual click-through of `/admin`.
- No Supabase migration was added or applied; the work uses existing notification settings tables and service-role RPCs.
- No GitHub push, Render deploy, Supabase migration reconciliation or provider activation was performed.
- A configured notification route is not proof that outbound delivery works. The worker, provider credentials, consent and real delivery evidence must be verified before enabling production notifications.
