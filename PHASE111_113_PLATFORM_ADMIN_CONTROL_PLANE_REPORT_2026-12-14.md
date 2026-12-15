# Platform Owner Admin Control Plane — Phases 111–113

Date: 14 December 2026  
Source baseline: Phase 110 platform admin application  
Application route: `/admin`  
Supabase project: `logistics-automation-dev` (`luwkgniqmyqrktjubdwi`)

## Delivered in source

### Phase 111 — Administrator registry and role enforcement
- Added `platform_admin_registry`, with database foreign-key validation against existing Supabase Auth users and explicit roles: `administrator`, `support`, and `analyst`.
- Retained `PLATFORM_ADMIN_USER_IDS` as the bootstrap-owner recovery path. Bootstrap owner is not demoted by a registry mutation.
- Operational platform APIs now accept only the bootstrap owner or an active registry `administrator`. Support and analyst roles do not inherit tenant or operational write access.
- Registry administrator creation and status changes are owner-only. Administrators cannot grant or revoke other administrators. A user cannot change their own registry status.
- Server-side role resolution reads the registry on protected requests; user-editable metadata is never an authorization source.
- The Admin Access page lists registry users and supports grant, suspend, reactivate and revoke operations for the bootstrap owner.

### Phase 112 — Typed settings control plane
- Added `platform_settings` and immutable `platform_setting_versions`.
- Only a fixed allowlist of non-secret values can be edited: default currency, timezone, prospect retention days, demo document cap, support-session maximum duration and maintenance banner text.
- Every update validates the value type/range and requires a reason of at least 10 characters.
- Updates use one PostgreSQL RPC transaction for the current setting, version history and platform audit record. Rollback restores a prior value as a new version; it never rewrites history.
- Render secrets, OAuth credentials, encryption keys, scanner endpoints and worker/processing safety gates remain outside the browser-editable settings surface.

### Phase 113 — Scoped support operations
- Added support-session records with tenant, opener, purpose, `metadata_read_only` scope, status and a maximum 60-minute expiry.
- Opening and closing a session is atomic with its platform audit event.
- A support user can inspect only their own sessions and can inspect metadata only during their own active session. The endpoint returns company profile/onboarding metadata, integration provider/status metadata and aggregate shipment/document/job counts.
- Each metadata view is audited. It does not return customer document bytes, shipment field values, integration credentials, or write operations, and does not bypass tenant permissions.
- Support users cannot use the other operational platform APIs. Analyst users receive read-only metrics, audit and policy-setting views.

## Database migration and live verification

Migration `20261214114119_phase_111_platform_owner_control_plane` was applied to the connected development project.

Verified live:
- Project status `ACTIVE_HEALTHY`.
- Remote migration history includes `20261214114119` with name `phase_111_platform_owner_control_plane`.
- All five new tables exist and have RLS enabled.
- `anon` and `authenticated` have no table `SELECT` privilege; `service_role` has the required server-side access.
- All five privileged RPCs are `SECURITY INVOKER`; `anon` and `authenticated` cannot execute them; `service_role` can execute them.
- The setting RPC was exercised inside a transaction that was rolled back; no test setting was retained.
- Supabase issue scan still reports one warning: Auth leaked-password protection is disabled. This setting is not exposed through the connected Supabase management tools and must be enabled in the Auth dashboard before pilot use.

## Automated verification

- `npm run check`: passed.
- `npm test`: 573 tests total; 572 passed, 0 failed, 1 skipped (external Certificate of Origin benchmark PDF unavailable).
- Tests cover role separation, bootstrap owner behavior, control-plane RPC delegation, support-session metadata scope, migration security grants, admin UI role gating and platform audit aggregation.

## Explicitly not claimed

- No browser-based Playwright/Cypress E2E session has run. The local environment has no installed `@supabase/supabase-js` dependency, no package lockfile and no Docker engine; an offline lockfile generation attempt failed because the package is not cached.
- The Phase 111–113 source has not yet been pushed to GitHub or deployed to Render. A read-only Render recheck confirms `logistics-automation-api` (`https://logistics-automation-api.onrender.com`) still has the Phase 102 commit `471b78a739ed212606b41a896d147c11c4ba0e1f` live; auto-deploy is off. Do not assume these admin changes are live.
- No second administrator was added to the real registry; the bootstrap owner remains the only currently authorized platform administrator until the owner adds an existing Auth user from the UI after deployment.
- No real support session was opened because there are currently no customer tenants.
- No background worker or malware scanner was deployed. Keep document security scanning fail-closed and demo processing disabled.
- Live provider OAuth/webhook journeys, customer document benchmarks, two-tenant isolation tests, load/failure tests and backup/restore drills remain release gates.

## Next phases

- Phase 114: browser E2E and accessibility automation against authenticated `/admin` and `/review` journeys.
- Phase 115: release deployment, Auth hardening, worker/scanner/provider readiness, isolation and recovery/load testing, and production acceptance evidence.
