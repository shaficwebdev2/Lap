# Phase 209 — Phase 2 Onboarding Database and API

**Baseline:** Phase 207 with Phase 0 repairs and Phase 1 shared admin foundation.  
**Scope:** Evidence-backed tenant activation and separate Go Live database/API gates.  
**Deployment:** Not deployed. No live Supabase, Render, GitHub, provider or customer data was changed.

## Lifecycle implemented

### Activation

A pending tenant can be activated only through `platform_activate_tenant`, which locks the tenant row and checks:
- a saved company operational profile with a non-empty legal name;
- an active tenant membership with the `company_admin` role;
- an active intake method.

Manual upload is a valid intake method and provisions the existing system-managed manual integration inside the same transaction. Email and WhatsApp require an already active integration. Activation records the first three onboarding checkpoint evidence entries and an audit event.

The generic `platform_set_tenant_status` RPC now rejects `pending` → `active`, preventing a caller from bypassing the activation readiness gate. Reactivation from `suspended` remains a separate audited status operation.

### Go Live

Go Live is separate from activation and requires:
- an active, published CSV output profile (`generic` / `custom`);
- a shipment in `output_generated` state, with a current-revision approved review decision and a CSV output tied to that published profile;
- a recorded customer acceptance with representative name, role, method and evidence reference.

The Go Live RPC locks the tenant, rechecks all gates, records the final onboarding evidence, sets `tenants.go_live_at`, and writes an audit event. ASYCUDA XML is explicitly optional and is not part of the Go Live gate.

### API

- `GET /api/v1/platform/onboarding`
- `GET /api/v1/platform/tenants/:id/readiness`
- existing `PATCH /api/v1/platform/tenants/:id/status` now calls the guarded activation RPC for pending tenants and the existing lifecycle RPC for suspension/reactivation
- `POST /api/v1/platform/tenants/:id/customer-acceptance`
- `POST /api/v1/platform/tenants/:id/go-live`

All routes require platform-admin authorization and use service-role-only database functions. Acceptance evidence is not exposed to company workspace APIs.

## Verification

- Full Node suite: **783 tests; 782 passed; 0 failed; 1 skipped**.
- `npm run check`: **286 JavaScript files; 0 syntax failures**.
- Focused tenant-admin API, shared-admin foundation and lifecycle tests passed.
- SQL lifecycle behavior is covered by source contract tests, but the new migration has **not** yet been executed on disposable PostgreSQL. The Phase 0 GitHub Actions database job remains a mandatory verification gate.

## Not yet complete

- The four-step company creation wizard, Uganda-default company profile creation, preferred intake method, server-generated one-time temporary credentials and forced first-password-change lock were completed in Phase 210. Idempotent tenant creation remains outstanding.
- The onboarding screen now displays readiness, activation, acceptance and Go Live actions; the detailed company profile/integration/output setup screens remain in their respective later phases.
- No browser automation, mobile device acceptance, live two-tenant isolation, worker/scanner or provider acceptance has been performed.
