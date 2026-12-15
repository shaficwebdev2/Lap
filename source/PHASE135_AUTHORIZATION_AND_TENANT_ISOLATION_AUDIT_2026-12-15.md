# Phase 135 — Authentication, Authorization and Tenant Isolation Audit

Date: 2026-12-15  
Baseline: Phase 134 source archive.  
Scope: Supabase migration history, tenant permission helper, RLS enablement, private Storage buckets, platform control-plane access, service-only tables and existing security regression coverage.

## 1. Full schema inventory

The migration history was enumerated from actual `CREATE TABLE public.*` statements rather than relying only on a manually selected business-table list.

- Public tables created in the migration history: **83**.
- Tables with RLS enabled directly or through the migration's explicit `FOREACH` RLS loops: **83**.
- Tables missing RLS enablement in the source migration history: **0**.

The new test discovers the table inventory from SQL and independently discovers direct and dynamic-loop RLS enablement. It fails if a future migration adds a public table without enabling RLS.

## 2. Authorization checks

Reviewed the current tenant permission helper and existing security tests:

- `app_private.current_user_has_tenant_permission` derives the actor from `auth.uid()`; it does not accept a caller-supplied actor ID.
- Tenant permission evaluation requires an active membership and active tenant, with role-permission matching.
- The helper is not executable by `PUBLIC` or `anon`; authenticated execution is explicitly granted for RLS evaluation.
- Platform control-plane tables have RLS enabled and direct privileges revoked from `anon` and `authenticated`; privileged access is through server-side service-role APIs after server-verified platform-admin authorization.
- Existing tests cover private business buckets, tenant-prefixed object keys, output-download permission, service-only queues/credentials, sensitive telemetry read permissions, and platform control-plane restrictions.

## 3. Regression hardening added

Added `test/phase-135-complete-rls-inventory.test.mjs`:

1. Dynamically inventories every public table created by migrations and asserts RLS enablement for all 83.
2. Verifies the tenant permission helper derives identity from `auth.uid()` and requires active membership and tenant state.
3. Verifies platform-admin registry tables remain RLS-enabled and unavailable through direct browser-role table grants.

## 4. Verification

- Full `npm test`: **627 total; 626 passed, 0 failed, 1 skipped**.
- `npm run check`: **225 JavaScript files syntax checked; 0 failed**.
- The one skipped test still requires the external Certificate of Origin benchmark PDF.

## 5. Critical limitations

Migration-source inspection cannot prove that every migration has been applied to the currently connected Supabase project or that its live policies match the source. This phase does not claim a live penetration test or successful adversarial two-tenant test.

Still required in an authorized staging environment:

- Create two real tenant accounts and attempt cross-tenant reads/writes across all company API surfaces.
- Attempt cross-tenant Storage object reads, writes, deletes and signed URL access.
- Verify exports and generated output download permissions across tenants.
- Verify background-worker service-role access is limited by explicit tenant scoping in worker logic.
- Reconcile live `supabase_migrations.schema_migrations` with the local migration set and inspect actual `pg_policies`, grants and bucket policies before release.

No live Supabase project, tenant data, Auth users, Storage objects, Render service or GitHub repository was changed. No remote migrations were applied.

## Status

**Phase 135 source-level authorization and RLS inventory audit complete. Live adversarial two-tenant and Storage isolation verification remains a release gate.**
