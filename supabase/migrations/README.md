# Supabase migration status and safety notes

**Current development-project status (14 December 2026):** the connected `logistics-automation-dev` project is healthy and the migration history now includes Phases 57–58 plus all eight deployment groups through Phase 102. The Phase 57/58 remote versions are `20261212190201` and `20261212190251`. The eight Phase 59–102 versions are `20261214090601`, `20261214090814`, `20261214090828`, `20261214090834`, `20261214090841`, `20261214090849`, `20261214090854`, and `20261214090901`. Phase 111–113 is applied as remote version `20261214114119` (`phase_111_platform_owner_control_plane`). Active local filenames have been aligned to those exact remote versions to prevent accidental replay. Phase 46 invitation SQL remains archived and intentionally unapplied.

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

The eight deployment migrations are now recorded remotely and local filenames match the applied migration versions. The remote database has no tenant or shipment business records. All five Storage buckets are private and contain zero objects as of the post-deployment verification.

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


## Prospect Demo Centre — Phases 78–99 (applied to development project)

The four migration groups are applied and their tables are RLS-enabled. The `prospect-demo-documents` bucket exists, is private, and has a 50 MiB limit. The demo processing feature remains disabled pending malware-scanner and end-to-end release verification. The latest migration adds demo output profiles/previews, quotas, lifecycle/retention, conversion, recovery and release evidence. See `docs/PHASES_90_TO_99_BUILD_NOTES.md`.

## Remote Supabase deployment — Phases 57–99

A live-state inspection of `logistics-automation-dev` (`luwkgniqmyqrktjubdwi`) on 14 December 2026 confirmed that Phases 57–58 and all eight rebuilt migration groups through Phase 102 are applied. The remote migration ledger contains versions `20261214090601`, `20261214090814`, `20261214090828`, `20261214090834`, `20261214090841`, `20261214090849`, `20261214090854`, and `20261214090901`. All five Storage buckets are private and empty. The 31 expected new tables are present with RLS enabled; the supervisor permission checks pass.

Use `SUPABASE_REMOTE_DEPLOYMENT_RUNBOOK.md` at the repository root for the exact migration order, safe CLI deployment procedure, required Auth/runtime settings and release boundaries. The read-only `supabase/verify_phases_57_99.sql` verification was run after deployment: all expected tables, private buckets and service-role-only RPC grants passed; demo tables have no authenticated-user policies. Do not use `supabase db reset` against the remote project. Do not mark migrations applied with `migration repair` unless the database schema has independently been verified to contain the exact migration effects.


## Source repairs — Phases 101–102 (14 December 2026)

- `20261214100000_phase_101_review_permission_and_supervisor_role.sql` adds the missing `shipments.review` permission, assigns it to operational tenant roles, creates the dedicated `supervisor` role with operations-manager permissions plus `validation.override_blocker`; company administrators do not receive blocker-override permission unless they are separately designated as a supervisor, and adds a service-role-only direct-account creation RPC that accepts the explicit role code.
- `20261214101000_phase_102_manual_upload_worker_scan_handoff.sql` updates the attachment-ingest claim RPC so fully stored manual uploads are processed by the same worker scan, release and durable-receipt path as provider intake. Incomplete manual uploads remain unclaimable until all original attachments are stored.
- Both migrations are applied remotely as versions `20261214090854` and `20261214090901`. The supervisor permission matrix passes; the manual-upload claim RPC is service-role-only.


## Platform Owner Admin control plane — Phases 111–113

- `20261214114119_phase_111_platform_owner_control_plane.sql` creates the server-only administrator registry, typed non-secret settings and immutable setting history, metadata-only support sessions, and platform-admin audit records.
- All five tables have RLS enabled. `anon` and `authenticated` have no table privileges; the server uses `service_role` only.
- The five mutation RPCs are `SECURITY INVOKER`, have execution revoked from `PUBLIC`, `anon` and `authenticated`, and are granted only to `service_role`. They atomically commit state plus audit/history.
- The bootstrap owner remains the server-side `PLATFORM_ADMIN_USER_IDS` allowlist. Registry administrators are resolved on every protected request; support and analyst roles do not inherit operational company access.
- Live verification on 14 December 2026 confirmed the migration ledger, RLS and table grants, and RPC execution privileges. Use `supabase/verify_platform_admin_control_plane.sql` for a repeatable read-only check. Auth leaked-password protection remains disabled and must be enabled in Supabase Auth settings before pilot use.
- These database changes do not imply that the Phase 111–113 source is deployed to Render. Browser E2E, worker/scanner, provider connectivity and production acceptance remain outstanding.

## Live-state verification — 18 December 2026

A fresh read-only inspection of `logistics-automation-dev` (`luwkgniqmyqrktjubdwi`) confirmed the project is `ACTIVE_HEALTHY`. The remote migration ledger contained 97 migrations through Phase 111, while this source contained two additional migrations for worker heartbeat monitoring and platform validation-profile control. Both additive migrations were applied successfully to the development project.

Supabase recorded their remote versions as:

- `20261218100836_phase_150_worker_heartbeat_and_release_evidence`
- `20261218100852_phase_158_platform_validation_profile_control`

The local migration filenames have been aligned to those recorded versions to prevent a later `db push` from attempting to apply them again. The database now records 99 migrations, matching the 99 SQL migration files in this source tree.

Post-application verification confirmed `public.worker_heartbeats` exists with RLS enabled, and no public-schema table returned by the project table listing had RLS disabled. All five Storage buckets (`format-samples`, `prospect-demo-documents`, `shipment-documents`, `shipment-outputs`, `shipment-schemas`) are private and currently contain zero objects. The development project currently has one tenant and no shipment/document records, so it still needs a deliberate demo shipment or customer sample documents before a live operational walkthrough.

Supabase's current security issue check reports leaked-password protection disabled. This is an Auth dashboard setting; it was not changed by these SQL migrations. Supabase documents that leaked-password protection is available on Pro and above: https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection.

- Phase 203 creates new customer tenants in the schema-supported `pending` state; platform onboarding configuration remains available while tenant operational access stays blocked until the six evidence-backed release checkpoints pass and an audited activation is performed.
