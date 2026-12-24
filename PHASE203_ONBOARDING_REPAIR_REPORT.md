# Phase 203 — Company Onboarding Repair

## Baseline

Built from the Phase 202 authoritative codebase: `Lap-Phase202-Full-Frontend-Visual-Redesign.zip`.

## Defects confirmed

1. The Onboarding Pipeline had no primary action to start a company. Company creation was hidden in Companies behind a secondary action.
2. The tenant-creation RPC returned `tenant_id`, while the browser expected `tenant.id`; a successful create therefore did not reliably open the new company's onboarding workspace.
3. `platform_create_tenant_with_owner` created every new tenant with status `active`, bypassing the six-checkpoint activation gate that the platform API otherwise enforced.
4. The UI counted only a non-schema `setup` status, while the actual schema-supported pre-activation status is `pending`.
5. The onboarding copy implied that the first administrator could sign in before tenant activation, which is not guaranteed while tenant operational access is blocked.

## Changes

- Added a prominent **Start new onboarding** action directly to the Onboarding Pipeline. It opens Companies, reveals the tenant-creation form, scrolls it into view and focuses the company-name field.
- Normalized the create API response to expose both `id` and `tenant_id` for compatibility.
- Updated the post-create flow to resolve the created company after refreshing the company list and open its Onboarding tab automatically.
- Added tenant slug validation guidance in the creation form.
- Added migration `20261224120000_phase_203_company_onboarding_pending_state.sql`. New companies are now created as `pending`; the initial company-admin membership is provisioned, and the existing six-checkpoint activation gate remains responsible for activation.
- Updated pipeline counts and filters to recognize `pending` as setup.
- Corrected onboarding language so account provisioning and post-activation login verification are not conflated.
- Added regression tests for the entry point, tenant response contract, pending creation state and activation gate.

## Verification

- `node --check public/admin.js` — passed.
- `node --check src/http/tenant-admin-api.mjs` — passed.
- `npm run check` — passed; 278 JavaScript files syntax-checked, zero failures.
- `npm test` — 757 tests, 756 passed, 0 failed, 1 skipped (optional external benchmark PDF unavailable).

## Required deployment step

Apply the new Supabase migration before deploying the Phase 203 application code. Then deploy the app and verify in the live `/admin` workspace by creating a test company, confirming it appears as `pending`, opening its onboarding tab, and confirming activation is rejected until all six checkpoint records are completed.

No live Supabase or Render deployment was performed as part of this build. Live tenant creation and browser acceptance remain to be verified against the connected production environment.
