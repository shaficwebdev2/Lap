# Live Supabase schema reconciliation — 2026-12-11

Scope: read-only inspection of the existing Supabase project. No migration, data write, bucket creation, or deployment was performed during this inspection.

## Migration history

The live `supabase_migrations.schema_migrations` history currently ends at Phase 32 (`20261209065217`, `phase_32_notification_privacy_and_expiry`). The local source migrations not present in that live history are:

- Phase 35 — tenant operational profile and onboarding checklist
- Phase 36 — two-person output-profile change approval
- Phase 37 — output-profile preview tests
- Phase 41 — format onboarding sample storage foundation
- Phase 42 — platform tenant lifecycle
- Phase 43 — platform company configuration
- Phase 44 — suspension-aware background job claiming
- Phase 46 — platform initial staff invitations

There are numbering gaps in the local migration history (33–34 and 38–40); do not infer that those are safe to ignore without reviewing the migration archive/source of truth. Do not reset the database or apply the entire local folder blindly.

## Live prerequisites confirmed

- `public.tenants.status` supports `pending`, `active`, `suspended`, and `closed`, matching the lifecycle RPC assumptions.
- `public.audit_events` includes nullable `reason`, `metadata`, `actor_user_id`, and `actor_kind`; its actor-kind constraint accepts `user`, `system`, and `platform_support`.
- Tenant membership status supports `invited`, `active`, `suspended`, and `revoked`.
- All five tenant roles required by platform invitations exist: `company_admin`, `document_officer`, `reviewer_approver`, `operations_manager`, and `read_only_auditor`.
- The five job-claim RPCs replaced by Phase 44 already exist with matching function signatures. `claim_notification_outbox` has the same table return shape used by Phase 44, including `integration_id`.
- `shipment-documents` and `shipment-schemas` buckets exist and are private. The `format-samples` bucket does not yet exist; Phase 41 creates it as private with a 50 MiB limit.
- The live `tenant_output_profiles` table contains the Phase 36 prerequisites including `target_system`, `message_type`, `profile_key`, and XSD bundle manifest object key.
- The Phase 35/36/41 target tables (`tenant_operational_profiles`, `tenant_onboarding_steps`, `tenant_output_profile_change_requests`, `format_onboarding_sessions`, and `format_onboarding_samples`) are not present yet, consistent with those migrations not being applied.

## Required migration rollout checks

Before applying Phases 35–37 and 41–46:

1. Obtain/inspect the complete canonical migration source for all local phases and reconcile the 33/34 and 38–40 gaps.
2. Compare every `CREATE OR REPLACE FUNCTION` signature and return type with the live definition, not only the five job-claim functions.
3. Confirm all prerequisites for Phase 37 output profile preview and Phase 41 storage bucket policies.
4. Confirm Phase 43's profile and onboarding tables are created by Phase 35 before its functions are installed.
5. Apply migrations in a reviewed transaction/maintenance window with a verified backup and then compare the resulting schema, grants, RLS policies, buckets, and function definitions.
6. Only after schema verification, deploy matching API and worker code.

This report is a snapshot of live facts at inspection time, not approval to apply migrations.

Phase 47 is also source-only and depends on Phase 41's `format_onboarding_sessions`, `format_onboarding_samples`, and private `format-samples` bucket. The bucket and tables were not present in the inspected live schema snapshot, so Phase 41 must precede Phase 47.

Phase 48 is also a local source-only migration and depends on Phase 41's format sample tables. The Phase 49 application changes require no new migration, but they still rely on the Phase 41/47/48 schema and private `format-samples` bucket. The live snapshot recorded that bucket and those tables as absent.
