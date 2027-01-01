# Lap — Phase 154 Customer Integration Boundary Hardening

**Build base:** Phase 153 platform-controlled integration onboarding  
**Date:** 2026-12-16

## Implemented

1. Removed the Integrations item and connection-management toolbar control from the company `/review` workspace.
2. Removed the customer integration setup UI, including OAuth start, manual token entry, provider disconnect, connection listing and notification-route/reminder editing.
3. Replaced the former customer integrations view with a safe message directing connection changes to Lap platform administration.
4. Updated the customer onboarding checklist copy: intake channels are configured centrally; company staff manage the resulting shipment documents and operational queues.
5. Closed legacy `/api/v1/tenants/:tenantId/integrations` endpoints to customer users, including users who still hold the historical `integrations.manage` permission. They receive `403 PLATFORM_ADMIN_ACCESS_REQUIRED`; platform setup must use the explicit `/api/v1/platform/tenants/:tenantId/integrations` route.
6. Closed legacy tenant OAuth-start routes to customer users. OAuth initiation must use the dedicated platform-admin endpoint.
7. Restricted notification-route and reminder-policy writes to verified platform administrators. This prevents customer users from using direct HTTP calls to reconfigure provider-linked notification channels.
8. Preserved the existing tenant-bound storage/query model and encrypted integration credential handling.
9. Updated legacy tests to assert the new boundary and added a notification-configuration authorization regression test.

## Verification

- `npm test`: **700 tests; 699 passed; 0 failed; 1 skipped**. The skipped test requires the external Certificate of Origin benchmark PDF.
- `npm run check`: **245 JavaScript files syntax-checked; 0 failed**.
- No live OAuth, Meta webhook, customer tenant, or provider message test was possible in this build environment.
- No Supabase migration was required for this code-only boundary change.

## Remaining work / release gates

- Add the platform-admin UI for configuring outbound missing-information notification routes and reminder policies. The customer-side write routes are now intentionally blocked, so this configuration must be exposed in `/admin` before using automated outbound notifications.
- Add end-to-end tests with a real platform-admin account and two isolated tenants; verify a platform admin can configure tenant A without reading or changing tenant B.
- Configure real Google, Microsoft and Meta credentials, consent, webhook endpoints and provider subscriptions; verify inbound events and delivery retries.
- Run full release preflight, clean dependency install, authenticated browser acceptance and security review.
- Apply migrations only after reconciling the live Supabase migration history; do not apply historical migrations blindly.
- Reconcile GitHub commit, Render deployed commit and Supabase migration head before production activation.

## Deployment

No GitHub push, Render deploy, Supabase migration or live provider configuration was performed.
