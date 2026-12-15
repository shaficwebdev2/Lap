# Phase 50 — Audit visibility and original-file retention guards

**Baseline:** `logistics-automation-complete-phase49.zip`  
**Date:** 12 December 2026  
**Current status:** applied and verified in the live development Supabase project as migration `20261212095159_phase_50_audit_and_storage_retention_guards`; RLS initplan optimization follow-up applied as `20261212095247`. The live-schema observations below describe the pre-rollout snapshot and are retained as historical evidence.

## Implemented

1. Added `audit.read` permission and assigned it only to the tenant-scoped `company_admin` role.
2. Replaced the broad active-member audit read policy with a company-administrator-only policy.
3. Removed the ordinary authenticated-user DELETE policy for `shipment-documents`. The source files remain retained; normal business workflows must use reversible status changes rather than deleting originals.
4. Added migration-source tests that assert the policy changes and guard against destructive SQL against shipments, documents, document versions or audit history.
5. Restored the original first eight bootstrap migration SQL bodies from the earlier `Logistics-automation-v0.8.1.zip` artifact. The version/name prefixes match the live migration history.
6. Reconstructed the two original shipment storage migration bodies from the current development project's bucket configuration and `pg_policies` definitions. These two reconstructed migrations must be validated on a clean isolated Supabase project before being treated as a verified clean-install bootstrap.

## Pre-rollout live development database reconciliation — read-only inspection

Project: `logistics-automation-dev` (`luwkgniqmyqrktjubdwi`). Project status at inspection: `ACTIVE_HEALTHY`.

- The live migration history ends at `20261209065217_phase_32_notification_privacy_and_expiry`.
- The Phase 49 source contains later migrations for phases 35–37, 41–44 and 46–48 that are not present in the live migration history.
- The live public schema does not yet contain `tenant_operational_profiles`, `tenant_onboarding_steps`, or the Phase 41+ format-onboarding tables.
- The live storage configuration contains `shipment-documents`, `shipment-outputs` and `shipment-schemas`; `format-samples` is absent.
- The live `shipment-documents` bucket has an authenticated tenant-member DELETE policy. This conflicts with the confirmed no-permanent-deletion requirement and is removed by the Phase 50 migration.
- The live `audit_events` table has a SELECT policy for all active tenant members. This is broader than the confirmed company-administrator-only audit access and is restricted by the Phase 50 migration.
- Supabase security checks report leaked-password protection disabled; enable it before onboarding real employees. Five service-role-only tables have RLS enabled without ordinary-user policies (verify intended server-only access); two foreign-key indexes are reported missing. The checks are available and completed, but these findings need explicit remediation/acceptance.

The migration-number gaps (33–34, 38–40 and 45) are not filled with invented migrations. They remain an explicit reconciliation item: determine whether they were intentionally skipped, exist in another artifact, or were never created. Do not infer missing schema from phase numbers alone.

## Safety boundary and application evidence

The initial Phase 50 inspection did not change the live database. After subsequent read-only reconciliation and sequential migration validation, Phase 50 was applied and its policies were verified in the connected development project. No business rows were deleted or reset. Do not run `supabase db reset` or blindly apply the entire migration directory.

## Verification

- Phase 49 baseline: 320 passed, 0 failed, 1 skipped.
- After Phase 50 source tests: 323 passed, 0 failed, 1 skipped.
- The skipped Certificate of Origin benchmark still requires the external benchmark PDF.
- The new Phase 50 migration has source-level assertions; it has not yet been executed against PostgreSQL. A clean isolated database test and Supabase security issue review remain required.
- `npm run check` passes after adding the Phase 50 test to the syntax-check list.
- A `package-lock.json` could not be generated because the npm registry returned `EAI_AGAIN` and the package was not cached offline; do not fabricate a lockfile.

## Remaining work following Phase 50

- Verify restored bootstrap and storage migrations on a clean isolated Supabase project.
- Complete two-tenant negative tests across database, APIs, Storage, signed URLs, workers, reports, audit and exports.
- Build company-admin audit search/export endpoints and CSV/PDF export with export audit events (Phase 52).
- Build stale account-action reconciliation and operations visibility (Phase 53).
- Run real Auth account lifecycle integration tests; Phase 51 source/API tests are not a substitute for live Auth proof.
