# Phase 207 — Phase 0 Repair Report

**Baseline:** `Lap-Phase207-Verification-Handoff.zip` (`lap-phase206-work/` repository root)  
**Scope:** Phase 0 repairs from `Onboarding_and_Demo_Redesign_Prompt.md` only.  
**Production status:** NOT APPROVED. Connected `logistics-automation-dev` was inspected read-only; no live Supabase database, Render service, provider account, or production data was changed.

## Repairs made

1. Escaped apostrophes in the Phase 36 and Phase 50 SQL string literals using PostgreSQL string doubling.
2. Replaced invalid `p_job.id` references with the declared `p_job_id` argument in demo processing completion.
3. Qualified the expiry-event `SELECT` columns from `changed` and `platform_demo_workspaces` to remove ambiguous `id` and `prospect_id` references.
4. Supplied the exact mandatory demo watermark in both definitions of `platform_record_demo_output_preview`.
5. Removed the API's call to the undefined `platform_reserve_demo_usage` RPC. The existing database `BEFORE INSERT` trigger is the single atomic quota authority, preventing a missing-RPC failure and double reservation.
6. Updated `platform_prospects.pipeline_status` and `converted_tenant_id` together during conversion, satisfying the existing consistency constraint.
7. Removed the stale Demo Centre table-row click delegate. The explicit prospect/demo/activate buttons remain the authoritative actions and carry their own record IDs.

## Verification performed in this workspace

- `npm run check`: **passed** — 281 JavaScript files checked, zero syntax failures.
- `npm test`: **passed** — 770 tests discovered, 769 passed, zero failed, one skipped because an external benchmark PDF was not present.
- Focused Phase 0 / Phase 86–87 / Phase 90–99 regression tests: **24 passed, zero failed**.
- `node --check scripts/run-database-migrations.mjs`: **passed**.
- `node --check public/admin.js`: **passed**.
- `node --check src/http/platform-demo-release-api.mjs`: **passed**.

## Connected development database comparison (read-only)

The connected `logistics-automation-dev` project reports the Phase 36, Phase 50, Phase 86–87, Phase 90–99, and Phase 203 migrations as applied. Read-only `pg_get_functiondef` inspection confirmed that the deployed definitions of `platform_complete_demo_processing_job`, `platform_expire_demo_workspaces`, `platform_convert_demo_prospect`, and `platform_record_demo_output_preview` still contain the corresponding defects. A forward migration, `20261231120000_phase_208_demo_database_repairs.sql`, was therefore added so an already-migrated database can receive the function repairs without rewriting migration history. The forward conversion function preserves the live database's stricter `SEPARATE_TRANSFER_WORKFLOW_NOT_IMPLEMENTED` guard; it does not enable data or configuration transfer.

One migration-history discrepancy was observed: the development database records Phase 203 under version `20261224074155`, while this archive's Phase 203 file is named `20261224120000_phase_203_company_onboarding_pending_state.sql`. The deployed `platform_create_tenant_with_owner` function body matches the local Phase 203 file, but the version mismatch must be reconciled deliberately before any `supabase db push`/migration deployment. This package does not rename or repair that history entry.

## Database verification still pending

A disposable PostgreSQL migration/RPC inventory runner was added at `scripts/run-database-migrations.mjs` and a PostgreSQL 17 CI job was added to `.github/workflows/quality.yml` (matching the connected development database's major version). It creates minimal Supabase-compatible `auth` and `storage` test objects, applies all SQL migrations in filename order, then checks that literal RPC names used by `src/` exist in the migrated `public` schema.

This environment has no `psql`, PostgreSQL server, Docker, Podman, or Supabase CLI binary, so that database runner could not be executed locally. Its GitHub Actions result must be checked before treating fresh-database migration compatibility as verified. The runner checks schema migration and RPC presence; it does **not** yet execute the full prospect → consent → demo workspace → upload/scan → processing → review → preview → conversion journey with real database fixtures. The forward migration has not been applied to the connected development database.

## Explicitly not changed in Phase 0

- No existing migration history was rewritten or deleted; the two historical migration files were repaired in place as specifically requested by the build prompt. A separate Phase 208 forward migration repairs the four deployed database functions.
- No new tenant activation / Go Live lifecycle was implemented. That is the later onboarding phase, not part of Phase 0.
- No live migration was applied, no production data was touched, and no provider credentials were configured.
- No new npm dependency or lockfile was introduced.
- No scanner, consent, tenant-isolation, immutable-original, or audit guard was bypassed.

## Next gate

Do not proceed to the onboarding UI/database redesign or production testing until the new PostgreSQL CI job has run and its output has been reviewed. A passing migration/RPC check is necessary but not sufficient; the two end-to-end database journeys and staging tenant-isolation tests remain release gates.
