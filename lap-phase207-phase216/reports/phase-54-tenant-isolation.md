# Phase 54 — Two-tenant isolation verification

**Status: IN PROGRESS — permission-policy defect fixed and source/live checks passing; end-to-end two-tenant negative testing remains blocked until isolated test identities and tenant fixtures can be provisioned.**

## Scope

Verify that a member of Company A cannot read, alter, download, sign, export, or cause background processing against Company B's data. The security boundary includes PostgreSQL RLS, API authorization, Storage object paths and signed URLs, privileged RPCs, background workers, format samples, tenant configuration, audit records, and generated outputs.

## Baseline inspected

- Development Supabase project was active and migrations through Phase 53 were present.
- All inspected `public` business tables had RLS enabled. Tenant-owned rows were protected by active-membership or permission predicates. Internal queues, credentials, OAuth state, account-action recovery, notification routes and format-onboarding records were service-only with RLS enabled and no browser policies where intended.
- All four file buckets were private: `shipment-documents`, `shipment-outputs`, `shipment-schemas`, and `format-samples`.
- Original shipment-document Storage DELETE access for authenticated users had already been removed by Phase 50.
- The project had zero tenants, zero memberships, zero shipments, zero documents, zero outputs and zero audit rows at the time of inspection. This means no real two-company fixture existed for end-to-end cross-tenant tests.

## Defect found and corrected

Five live RLS policies called `app_private.has_tenant_permission(...)`. The helper was revoked from `authenticated` and executable only by `service_role`, while the policies run for authenticated users. The affected policies were:

- `public.audit_events` company-administrator read policy.
- `public.tenant_output_profile_change_requests` manager read policy.
- `public.tenant_output_profile_preview_runs` manager read policy.
- `storage.objects` tenant output-schema read policy.
- `storage.objects` generated-output read policy.

This meant permission-based authenticated reads could fail at function execution instead of evaluating the tenant permission.

Applied migration `20261212111735_phase_54_current_user_tenant_permission_rls`:

- Added `app_private.current_user_has_tenant_permission(tenant_id, permission)` as a stable, `SECURITY DEFINER` helper with an empty search path and fully qualified object references.
- The helper derives identity only from `auth.uid()`; callers cannot supply or impersonate an actor ID.
- Revoked execution from `PUBLIC`, `anon`, and initially `authenticated`, then granted execution only to `authenticated`.
- Replaced all five affected policies to use the new helper while preserving tenant scoping and permission requirements.
- No business rows or Storage objects were inserted, updated or deleted by this migration.

## Verification completed

- Live privilege check: `authenticated` can execute the new helper; `anon` and `PUBLIC` cannot.
- Live role simulation: under `SET ROLE authenticated` with a synthetic JWT subject, the helper returned `false` for an unrelated, nonexistent tenant.
- Live RLS query simulation: authenticated role successfully queried audit and output Storage policy paths without a function-execution error. Both returned zero rows because the development project contains no tenant data.
- Live policy catalog confirmed all five policies now call `current_user_has_tenant_permission`; no permission-based policy still calls the service-only helper.
- Source regression suite: 8 Phase 54 tests passed.
- Full automated suite: **377 passed, 0 failed, 1 skipped** (378 total). The skipped Certificate of Origin benchmark still needs its external reference PDF.
- `npm run check`: passed.

## Not yet proven — required before Phase 54 can close

Because there are no tenant memberships or test accounts in the development project, the following are not claimed as complete:

1. Company A cannot read Company B's database rows through the Data API or application API.
2. Company A cannot read, overwrite, delete or sign Company B's original documents.
3. Company A cannot read Company B's generated outputs or schemas, including guessed object keys and expired/replayed signed URLs.
4. Company A cannot read or change Company B's audit history, format samples, onboarding state, output profiles or configuration.
5. A Company A worker lease or replay cannot claim, mutate or complete Company B's work.
6. Cross-tenant export, report, reconciliation and account-management attempts are denied.

The next verification increment must create two disposable synthetic test tenants and two independent test identities in an isolated test environment, run explicit positive controls (each company can access its own fixtures) and negative controls (each company is denied access to the other's fixtures), and clean up only those disposable fixtures after evidence has been captured. Do not use real client records for this test.

## Outstanding security item

Supabase Security Advisor still reports **Leaked Password Protection Disabled**. Enable it in Authentication → Security and Protection before real pilot employee accounts are provisioned. This is a pilot-readiness blocker, not evidence that the tenant permission migration failed.
