# Supabase migration status and safety notes

**Current development-project status (12 December 2026):** the live project migration history is through Phase 58. Phase 57 and Phase 58 are recorded remotely as versions `20261212190201` and `20261212190251`; these remote version identifiers differ from the local source filenames (`20261212130000` and `20261212131600`). Do not blindly push or reapply the local Phase 57/58 files. Eight active migrations for Phases 59–99 and 101–102 remain pending. Phase 46 invitation SQL remains archived and intentionally unapplied.

## Applied after the recovered Phase 32 baseline

The following migrations through Phase 53 have been applied and verified in the connected development project:

- `20261212094724_phase_35_tenant_onboarding_configuration.sql`
- `20261212094841_phase_36_output_profile_change_approval.sql`
- `20261212094932_phase_37_output_profile_preview_tests.sql`
- `20261212094947_phase_41_format_onboarding_foundation.sql`
- `20261212095008_phase_42_platform_tenant_lifecycle.sql`
- `20261212095030_phase_43_platform_company_configuration.sql`
- `20261212095102_phase_44_suspend_tenant_background_work.sql`
- `20261212095143_phase_47_platform_format_sample_onboarding.sql`
- `20261212095152_phase_48_format_sample_structural_analysis.sql`
- `20261212095159_phase_50_audit_and_storage_retention_guards.sql`
- `20261212095247_phase_50_rls_initplan_optimization.sql`
- `20261212095738_phase_51_direct_account_lifecycle.sql`
- `20261212100842_phase_52_company_audit_search_and_export.sql`
- `20261212101036_phase_52_audit_access_validation_hardening.sql`
- `20261212103641_phase_53_member_account_action_recovery.sql`
- `20261212103739_phase_53_member_account_recovery_worker.sql`
- `20261212103959_phase_53_expired_recovery_lease_reclaim.sql`

Phase 46's email-invitation migration was **not applied**. It is archived under `supabase/archived_migrations/` because the approved workflow is direct account creation by an administrator, not invitations. Phase 51 also removed the earlier invitation/acceptance RPCs and disallowed `invited` as a membership status. Do not move the archived Phase 46 SQL back into the active migrations folder.

### Later applied migrations and pending work

The connected project also records these later migrations as applied:

- Remote version `20261212190201`, name `phase_57_reconciliation_source_snapshots`.
- Remote version `20261212190251`, name `phase_58_reconciliation_lifecycle`.

The local source SQL files are retained for reproducible source history, but their timestamps differ from the remote versions. The remote migration list is authoritative for deployment sequencing. Do not use `migration repair` to disguise schema drift; compare the live schema and function definitions before any repair or replay.

The eight pending migrations are listed in `SUPABASE_REMOTE_DEPLOYMENT_RUNBOOK.md`. The remote database currently has no tenant or shipment business records. The four existing private Storage buckets were verified empty during the latest read-only check; recheck before deployment.

## Important fresh-install limitation

The first eight foundation/authorization migration bodies were restored from the earlier source archive. The two initial shipment-storage migrations were reconstructed from the connected development project’s bucket and policy configuration. These are substantive SQL files, not empty placeholders, but the complete migration chain has not yet passed a clean-install rehearsal on an isolated Supabase project. Migration gaps 33–34, 38–40 and 45 also need source-artifact reconciliation before a fresh-project bootstrap can be certified.

**Do not run `supabase db reset` and do not treat this folder as a fresh-project bootstrap.** A complete, reviewed baseline schema export and clean-install rehearsal are still required before creating a new Supabase project from this repository.

## Applied security and operational controls

- `format-samples` is a private bucket with a 50 MiB object limit. Format sample tables and account-action records are RLS-enabled and service-role-only; no ordinary authenticated-user policies exist for them.
- Audit-event reads are restricted to users with the tenant-scoped `audit.read` permission, granted to company administrators. Ordinary authenticated users cannot delete original shipment documents through the removed storage policy.
- Audit and output-profile RLS policies wrap `auth.uid()` in scalar subqueries to avoid repeated per-row evaluation.
- Background workers claim new work only for active tenants. Work for suspended tenants is retained rather than deleted.
- Phase 51 creates active employee memberships directly, defaults employees to the `operations_manager` role, supports additional company administrators, records deactivation/reactivation/password-reset actions, and revokes sessions. Passwords are handled only by Supabase Auth Admin APIs and are never stored in application tables or audit records.
- Phase 53 adds durable Auth progress checkpoints, service-only lease-guarded recovery RPCs, expired-lease reclamation, company-admin operations visibility and a background-worker recovery batch. Password-reset recovery never guesses whether a new password was applied; it keeps the account blocked and requires administrator re-entry when the durable checkpoint is missing.

## Remaining verification

These migrations being applied does not establish production readiness. Still required: real Auth account-creation/deactivation/reset integration tests; two-tenant RLS and storage negative tests; live provider tests; malware scanning; OCR accuracy benchmarks; concurrency/failure tests; load tests; backup/restore drills; and a clean-install bootstrap. Supabase Auth leaked-password protection is still disabled and must be enabled in the project Auth settings before pilot use.


## Prospect Demo Centre — Phases 78–99 (pending remote deployment)

The migrations `20261212180000_phases_78_to_84_prospect_demo_foundation.sql`, `20261212190000_phases_86_87_demo_processing.sql`, `20261212193000_phases_88_89_demo_review_and_decisions.sql`, and `20261212200000_phases_90_to_99_demo_release_controls.sql` are present in source. They have **not** been applied or validated against the connected Supabase database as of the latest migration inventory. Do not apply them until the remote migration history is reconciled, SQL is reviewed, and a backup is taken. The latest migration adds demo output profiles/previews, quotas, lifecycle/retention, conversion, recovery and release evidence. See `docs/PHASES_90_TO_99_BUILD_NOTES.md`.

## Remote Supabase deployment — Phases 57–99

A live-state inspection of `logistics-automation-dev` (`luwkgniqmyqrktjubdwi`) on 12 December 2026 found the remote migration history through Phase 58 (`20261212190251`). The Phase 57 and 58 migrations are already applied. Eight migrations for Phases 59–99 and 101–102 remain pending in the order documented in `SUPABASE_REMOTE_DEPLOYMENT_RUNBOOK.md`. The `prospect-demo-documents` private Storage bucket is also absent; it is created by the Phase 78–84 migration. Existing shipment and format-sample buckets are already private and must remain so.

Use `SUPABASE_REMOTE_DEPLOYMENT_RUNBOOK.md` at the repository root for the exact migration order, safe CLI deployment procedure, required Auth/runtime settings and release boundaries. After deployment, run `supabase/verify_phases_57_99.sql` and confirm every expected object is present, the demo bucket is private, and service-role grants are correct. Do not use `supabase db reset` against the remote project. Do not mark migrations applied with `migration repair` unless the database schema has independently been verified to contain the exact migration effects.


## Source repairs — Phases 101–102 (14 December 2026)

- `20261214100000_phase_101_review_permission_and_supervisor_role.sql` adds the missing `shipments.review` permission, assigns it to operational tenant roles, creates the dedicated `supervisor` role with operations-manager permissions plus `validation.override_blocker`; company administrators do not receive blocker-override permission unless they are separately designated as a supervisor, and adds a service-role-only direct-account creation RPC that accepts the explicit role code.
- `20261214101000_phase_102_manual_upload_worker_scan_handoff.sql` updates the attachment-ingest claim RPC so fully stored manual uploads are processed by the same worker scan, release and durable-receipt path as provider intake. Incomplete manual uploads remain unclaimable until all original attachments are stored.
- Both migrations are source-only and have not been applied to the connected Supabase project. The remote migration history and actual schema must be rechecked before any deployment; take and verify the required backup first.
