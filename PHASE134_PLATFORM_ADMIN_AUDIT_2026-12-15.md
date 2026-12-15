# Phase 134 — Platform Administration Audit and Repairs

Date: 2026-12-15  
Baseline: Phase 133 complete source archive.  
Scope: Private `/admin` application, platform-admin APIs, access control, diagnostics, control-plane settings, support sessions, observability, company onboarding, prospect/demo workspaces and output-profile administration.

## 1. What was read and audited

The audit used the actual Phase 133 source, not an older design document. Files inspected included:

- `public/admin.html`, `public/admin.js`, `public/admin.css`
- `src/http/platform-control-api.mjs`
- `src/http/platform-observability-api.mjs`
- `src/http/tenant-admin-api.mjs`
- `src/http/platform-format-onboarding-api.mjs`
- `src/http/platform-output-profiles-api.mjs`
- `src/services/platform-admin-access.mjs`
- Platform-admin migrations and existing platform-admin, tenant-admin and observability tests.

The interface contains 11 platform areas: overview, companies, prospect CRM, demo centre, processing console, integrations, output profiles, reports/usage, admin access, audit/security and platform settings.

Existing source includes tenant onboarding and lifecycle, company configuration and membership overview, prospect pipeline and consent capture, isolated demo workspaces, document intake/scan state, output-format onboarding, XSD bundle validation, versioned output profiles, privileged admin registry, metadata-only support sessions, allowlisted policy settings with history/rollback, diagnostics, audit aggregation and persisted queue metrics.

## 2. Defect found and repaired

The platform control API correctly bounded request bodies at 16 KiB and rejected malformed JSON, but its outer error handler converted both client-input failures into HTTP 503 service-unavailable responses. That incorrectly presented malformed requests and oversized payloads as infrastructure outages.

Repair:

- Malformed JSON now returns HTTP 400 with `INVALID_JSON_BODY`.
- Oversized control-plane requests now return HTTP 413 with `REQUEST_BODY_TOO_LARGE`.
- Unexpected database/service failures continue to return HTTP 503.
- No request-body limit was weakened and no privileged endpoint was made more permissive.

## 3. Regression tests added

Added four tests in `test/platform-admin-control-plane.test.mjs` covering:

1. Malformed JSON returns 400.
2. Payloads exceeding 16 KiB return 413.
3. Unrecognized/protected platform setting keys are rejected before any database mutation.
4. A registry administrator cannot grant or revoke privileged platform accounts; those operations remain owner-only.

Existing platform-admin tests continue to cover bootstrap-owner identity, active registry role resolution, support/analyst separation, audited settings mutation, owner-only admin grants, metadata-only support sessions and session-bound support metadata access.

## 4. Verification

- Full `npm test`: **624 total; 623 passed, 0 failed, 1 skipped**.
- `npm run check`: **224 JavaScript files syntax checked; 0 failed**.
- The one skipped test still requires the external Certificate of Origin benchmark PDF.
- Archive integrity checked after packaging.

## 5. What this phase does not claim

This is a source-level audit and repair. It is not proof of live platform-admin browser acceptance, production access policy, remote migration state, Render deployment state, live Supabase tenant configuration, or a completed penetration test.

The following still require authorized staging/live infrastructure and cannot be truthfully completed from this local source archive alone:

- Authenticated browser testing for every platform-admin page and destructive action.
- Live verification of owner, administrator, support and analyst roles against Supabase Auth and the current registry.
- Live tenant onboarding and employee account lifecycle.
- Live demo upload/scanning and end-to-end processing.
- Live XSD/output profile acceptance against Uganda-approved ASYCUDA schemas and customer samples.
- Live worker and private malware scanner operation.
- Backup/restore and operational recovery drills.
- Reconciliation of GitHub, Render and Supabase deployed versions.

No remote database, Auth user, Storage object, GitHub repository, Render service, provider credential or paid resource was changed. No deployment was triggered.

## Status

**Phase 134 source audit and repair complete. Live platform-admin acceptance and release certification remain outstanding.**
