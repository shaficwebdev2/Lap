# Lap Phase 153 — Platform-controlled integration onboarding

## Implemented
- Added dedicated `/api/v1/platform/tenants/:tenantId/integrations` endpoints for platform-admin list, create and disable operations.
- Added platform-admin-only Gmail and Microsoft 365 OAuth start endpoint. OAuth state remains tenant-bound, actor-bound, single-use and short-lived; callback activation remains in the existing secure OAuth flow.
- Added platform-admin authorization before any privileged integration operation. The tenant ID is explicit in every request and all integration/receipt queries remain tenant-filtered.
- Updated `/admin` Integrations to launch Google/Microsoft consent and provide structured WhatsApp Business credential entry. Raw JSON credential entry has been removed from the interface.
- OAuth completion now returns to `/admin`, not the customer `/review` workspace.
- Provider tokens continue to use the existing encrypted credential storage. No token is returned to the browser after save.

## Important operational gates
- Configure Google and Microsoft OAuth client IDs/secrets, redirect URIs, Gmail Pub/Sub and Microsoft Graph notification settings in server environment before starting OAuth.
- Google/Microsoft account-owner or Microsoft tenant-admin consent may be required. The platform admin runs the setup from `/admin`; authorized customer consent is still required by the providers.
- WhatsApp requires valid Meta system-user authorization, phone number ID, WABA ID, and server-side Meta webhook verify/app-secret configuration. This UI does not fabricate or validate provider ownership.
- A stored integration is not evidence of live intake. Verify with real inbound test events and inspect intake receipts before marking onboarding complete.
- Legacy tenant-scoped integration APIs remain in the source for compatibility and existing tests. Customer-facing navigation does not expose provider configuration; a separate hardening pass should remove legacy tenant API access after any dependent customer notification settings are migrated to the platform control plane.

## Verification
- `npm run check`: 244 JavaScript files syntax-checked, 0 failures.
- `npm test`: 699 tests, 698 passed, 0 failed, 1 skipped (external Certificate of Origin benchmark PDF unavailable).
- No provider OAuth, Meta webhook, live tenant credential, Supabase migration, GitHub push, or Render deployment was performed in this environment.
