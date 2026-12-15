# Platform Owner Admin Application — Phases 104–110 Build Report

Date: 14 December 2026
Base: Phase 103 admin foundation
Application route: `/admin`

## Outcome

The Phase 103 single-page foundation has been expanded into a distinct, authenticated platform-owner application with a persistent sidebar/navigation model and separate workspace pages. The existing customer `/review` application remains separate and unchanged in its route and assets.

## Implemented

### Phase 104 — Application shell and navigation
- Dedicated `/admin`, `/admin.js`, and `/admin.css` static routes.
- Supabase sign-in and server-side `PLATFORM_ADMIN_USER_IDS` authorization check.
- Responsive navigation pages for overview, companies, prospects, demos, processing, integrations, output profiles, reports, admin access, audit/security, and settings.
- Company, prospect and demo workspaces render inside the application without replacing the customer review page.

### Phase 105 — Company workspace and onboarding
- Company operational profile editor with validated country, language, currency, time zone, units, document types and MBL/HBL settings.
- Ordered onboarding-step review and evidence-backed updates through platform APIs.
- Company membership view attempts the tenant-scoped member API and clearly reports permission restrictions instead of bypassing them.
- Company-specific format onboarding, sample upload, sample analysis, and session history.

### Phase 106 — Prospect CRM and consent-bound Demo Centre
- Prospect detail workspace with contact information, pipeline updates, notes and event history.
- Consent form requires grantor name/role, purpose, exact consent text snapshot, permitted scopes, evidence reference and optional expiry.
- Demo workspace creation and activation use existing server-side lifecycle RPCs.
- Demo document listing, private preview URL issuance, upload, processing request, pause/resume/close, legal hold, retention scheduling, report and release-gate view.
- Upload and processing remain fail-closed when malware scanner or worker gates are unavailable.

### Phase 107 — Customer output-format onboarding
- XML/CSV sample collection and analysis.
- XSD bundle upload supports selected schema files, explicit root-schema path and server-side validation.
- CSV draft creation requires explicit field mapping and confirmation of sample headers.
- XML draft creation requires explicit mapping JSON and a validated XSD storage object key.
- Preview and publish actions call the existing server-side versioned profile APIs; publication remains subject to server-side preview and validation gates.

### Phase 108 — Integrations workspace
- Tenant-scoped integration listing and disable controls.
- Encrypted-credential creation form uses the existing integration API.
- These routes require company-scoped `integrations.manage` permission. The platform owner is not silently granted tenant membership or a permission bypass; a separate platform-wide integration administration workflow remains outstanding.

### Phase 109 — Platform observability
- Added `GET /api/v1/platform/metrics` for exact live row counts across tenants, shipments, documents, jobs, prospects and demo records.
- Added `GET /api/v1/platform/audit` to aggregate existing tenant, prospect, demo-workspace and demo-document audit streams.
- Added `GET /api/v1/platform/diagnostics` exposing only environment-variable presence and boolean feature states. It never returns secret values.
- All three endpoints require authenticated users present in the server-side platform-owner allowlist.
- Financial reporting is deliberately limited to data that exists; no revenue, margin or provider-spend figures are invented.

### Phase 110 — Validation and security hardening
- Added focused tests for the admin application and observability endpoints.
- Reconciled migration tests with the actual consolidated migration filenames already deployed through Phase 102; no duplicate migration files were created.
- Updated the verification SQL header to identify it as a post-deployment, read-only check.
- Preserved existing customer dashboard routes and did not add browser-side secret storage.

## Verification results

- `npm run check`: passed.
- `npm test`: 564 tests total; 563 passed, 0 failed, 1 skipped.
- The skipped test requires an external certificate-of-origin benchmark PDF that is not included in the codebase.
- Static admin HTML inspection: 115 unique element IDs, zero duplicate IDs, 35 opening and 35 closing section tags.
- Literal DOM references were checked; all unresolved references are created dynamically inside the relevant workspace renderers.
- New observability API tests cover unauthenticated denial, non-admin denial, exact-count metrics, chronological audit aggregation and secret-value non-disclosure.

## Not yet production-complete

These are explicit remaining gates, not features to fake in the UI:

1. **Admin access governance:** authorization still uses the server-only `PLATFORM_ADMIN_USER_IDS` allowlist. A governed multi-admin registry with roles, MFA policy, approval and recovery workflows is not implemented.
2. **Editable global settings:** secrets, OAuth credentials, scanner endpoints, feature flags and worker controls remain read-only from this UI. They must use audited server-side configuration workflows; do not expose them as browser-editable text fields.
3. **Platform-wide company membership and integrations:** the existing endpoints are tenant-permission scoped. A dedicated audited platform support workflow is needed if the platform owner must manage these without a company membership.
4. **Worker and malware scanner:** no background worker is deployed and no private ClamAV endpoint is verified. Keep document scanning fail-closed and demo processing disabled.
5. **Live provider connectivity:** OAuth, Gmail Pub/Sub, Microsoft Graph and WhatsApp must be configured and tested with authorized accounts.
6. **Live browser E2E:** no Playwright/Cypress suite or authenticated end-to-end browser session has been run against the deployed `/admin` page.
7. **Production rollout:** this build has not been pushed to GitHub or deployed to Render. The current live Render service is still on the previously deployed Phase 102 commit until a new build is deployed.
8. **Dependency reproducibility:** the inherited codebase still has no `package-lock.json`; generate and commit an authentic lockfile before production release.
9. **Production security:** enable Supabase leaked-password protection, test tenant isolation, scanner behavior, private storage lifecycle, recovery and backup/restore before accepting customer documents.

## Safety boundaries preserved

- No automated ASYCUDA submission was added. XML/CSV output remains preview/download only.
- No demo processing worker was enabled.
- No malware scan requirement was disabled.
- No database reset or schema mutation was performed as part of this admin UI build.
- No secret values were read into the admin diagnostics response.
- No existing customer `/review` page was replaced.

## Next deployment sequence

1. Review this build archive and run the tests locally.
2. Push the Phase 110 codebase to the existing `main` branch using the user's approved Termux workflow.
3. Trigger a manual Render deploy (auto-deploy remains off).
4. Verify `/healthz`, `/admin`, admin sign-in, company workspace, prospect CRM, metrics and audit pages against the live service.
5. Complete the outstanding server-side access/settings work and production gates before enabling worker or demo processing.
