# Phase 187 — Platform Admin onboarding process and workspace reorganization

## Objective
Make the platform-admin customer onboarding journey discoverable, coherent and operationally safe without moving onboarding or provider configuration into the company workspace.

## Admin information architecture
- Added a dedicated **Onboarding pipeline** destination under Customer Delivery.
- Kept Companies as the tenant registry and company-specific configuration workspace.
- Kept Prospect CRM and Demo Centre as pre-provisioning qualification and permissioned demonstration tools.
- Kept Integrations, Output Profiles and Processing Console under platform operations.
- Kept privileged access, audit/security and platform policy under governance.

## End-to-end process map
1. **Prospect qualification and permission** — Prospect CRM records company/contact details, pipeline progress, permission evidence and authorized demo scope. Do not upload or process a prospect's documents without explicit permission.
2. **Tenant provisioning and first administrator** — platform admin creates an isolated tenant and the designated first company administrator. The tenant remains in setup status. Credentials are sent to Auth and are not retained or shown after creation.
3. **Company identity and operating profile** — verify legal name, country, currency, timezone, units and supported document/bill types.
4. **Company administrator and users** — verify administrator handover and sign-in. The company administrator manages employee accounts inside `/review`; platform admins do not silently join customer tenants.
5. **Document intake channels** — configure only the authorized channels selected by the customer (Gmail/Google Workspace, Microsoft 365 or WhatsApp Business) and perform a real inbound test. A saved integration is not considered verified merely because credentials exist.
6. **Customer output formats** — collect the actual customer CSV example. Configure XML only when the exact target message type, accepted example, schema/XSD, namespaces and code lists are available and validated. Publish versioned profiles only after review.
7. **Controlled sample validation** — process permissioned sample documents, inspect source evidence, resolve exceptions, compare output against customer-confirmed expected results and record limitations.
8. **Customer acceptance and activation** — record explicit acceptance from an authorized customer representative. The activation API now fails closed unless all six existing database-backed onboarding checkpoints are marked completed.
9. **Training, handover and ongoing operations** — train the customer team, provide support/escalation and retention guidance, monitor early processing, and use platform lifecycle/operations controls for later changes or offboarding.

## Implemented changes
- New responsive onboarding pipeline with counts for setup tenants, pending checkpoints, blocked checkpoints and active tenants.
- Pipeline filters for all companies, setup-only, blocked and active.
- Company cards show six-checkpoint completion progress, the next incomplete checkpoint and blockers, with direct links to the appropriate company workspace.
- End-to-end journey map explains qualification, provisioning, configuration, acceptance and ongoing operations.
- Existing six onboarding checkpoints now have consistent titles, concise descriptions, expected evidence and deterministic ordering.
- Document intake checkpoint opens the platform Integrations page with the correct company selected.
- Existing evidence update endpoint and audit reasons are preserved.
- Platform tenant activation now checks that all six onboarding checkpoints are completed before calling the existing audited status RPC. Missing checkpoints return HTTP 409 with the exact step codes; a database query failure blocks activation.
- No new database migration, tenant data mutation, credential change or provider activation was performed.

## Security and ownership boundaries
- All onboarding, tenant setup and provider credentials remain in `/admin`.
- `/review` remains the customer operational workspace; no platform onboarding controls were added there.
- Existing server-side platform-admin authorization is retained.
- Onboarding progress is evidence-led. A progress percentage is not itself permission to activate a tenant.
- Activation is blocked if a checkpoint is missing, pending, in progress or blocked.

## Verification
- `npm test`: 740 tests; 739 passed, 0 failed, 1 skipped.
- The skipped Certificate of Origin benchmark requires an external reference PDF dataset.
- `npm run check`: 271 JavaScript files syntax-checked; 0 failures.
- Added tests for onboarding navigation/process map, six checkpoint coverage, responsive onboarding styles, and both blocked and successful activation-gate paths.
- These are automated source/API tests. They do not replace authenticated browser testing against the live database, real provider tests, customer acceptance or a two-tenant isolation exercise.

## Deployment
- Built on the Phase 186 repository-root codebase.
- No Supabase migration is required for these changes; the API reads the existing `tenant_onboarding_steps` records.
- Push this repository-root archive to `shaficwebdev2/Lap` on `main`, then manually trigger Render deployment because auto-deploy is disabled.
- Do not claim the live admin has changed until the new Render deployment is confirmed live and authenticated browser-tested.
