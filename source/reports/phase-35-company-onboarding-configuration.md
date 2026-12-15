# Phase 35 — Company onboarding and operational configuration

## Implemented

- Added tenant-scoped operational profiles with country, timezone, currency, units, supported document types and Master/House B/L settings.
- Added six ordered onboarding steps with evidence summaries and database-enforced completion prerequisites.
- Added tenant creation trigger and backfill for existing tenants.
- Added `company.settings.manage`, granted to the tenant `company_admin` role.
- Added permission-gated API and UI for editing company settings and completing onboarding steps.
- Added arbitrary target-system identifiers to the output profile dashboard.
- Added output profile history pagination (100 per page) and dashboard loading up to 1,000 versions.
- Added profile comparison summary and a rollback action that clones a historical configuration into a new published version.
- Added focused API tests.

## Verification

- Focused company configuration API tests: 6 passed.
- Tenant administration tests: 7 passed.
- JavaScript syntax checks passed for newly added service, API and browser files.
- Full test suite and full repository check are run before packaging.

## Not included / not claimed

- The migration has not been applied to the live Supabase project.
- No two-person approval/change-request queue, scheduled effective date, or nested mapping semantic diff yet.
- The checklist records operator evidence; it is not an electronic customer signature.
- Live multi-tenant onboarding and receiving-system acceptance have not been performed.
