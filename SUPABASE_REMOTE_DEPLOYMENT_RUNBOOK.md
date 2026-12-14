# Supabase remote deployment — Phases 57–102

## Target verified

- Project: `logistics-automation-dev`
- Project ref: `luwkgniqmyqrktjubdwi`
- Region: `eu-west-1`
- PostgreSQL: `17.12.0.002`
- Status at inspection: `ACTIVE_HEALTHY`
- Remote migration history rechecked on 12 December 2026: through `20261212190251` (`phase_58_reconciliation_lifecycle`).

Do not use this runbook against `wifi-voucher-production`, `scholarbase-production`, or any other project.

## Remote state discovered

The following private buckets already exist and must be preserved:

- `shipment-documents` — private, 50 MiB limit.
- `shipment-outputs` — private, 50 MiB limit.
- `shipment-schemas` — private, 5 MiB limit.
- `format-samples` — private, 50 MiB limit.

The `prospect-demo-documents` bucket does not yet exist. A fresh read-only inventory also confirmed that the four existing buckets currently contain zero objects; recheck immediately before deployment because Storage object bytes are not included in a PostgreSQL logical dump. The Phase 78–84 migration creates it as private, with a 50 MiB limit and the allowlisted document MIME types. The demo bucket deliberately has no authenticated-user Storage policy; the trusted server uses the server-only Supabase key and performs the consent, workspace, scan and path checks.

The demo tables are absent from the remote project at inspection. Phases 57 and 58 are recorded as applied. Eight migrations (Phases 59–99 and 101–102) remain pending; the last remote-state inspection was 12 December and must be repeated read-only before deployment. The `prospect-demo-documents` bucket is still absent.

## Pending migrations — apply in this exact order

The live migration history confirms that Phases 57 and 58 are already applied. Do not reapply them. The remaining eight migrations are:

1. `20261212140000_phases_59_to_71_foundations.sql`
2. `20261212160000_phases_72_to_77_platform_managed_output_profiles.sql`
3. `20261212180000_phases_78_to_84_prospect_demo_foundation.sql`
4. `20261212190000_phases_86_87_demo_processing.sql`
5. `20261212193000_phases_88_89_demo_review_and_decisions.sql`
6. `20261212200000_phases_90_to_99_demo_release_controls.sql`
7. `20261214100000_phase_101_review_permission_and_supervisor_role.sql`
8. `20261214101000_phase_102_manual_upload_worker_scan_handoff.sql`

There are no separate migration files for Phase 55–56 or Phase 85. Do not move `supabase/archived_migrations/` into the active migrations directory. In particular, Phase 46's invitation workflow is intentionally archived; the approved employee-account workflow is direct creation by a company administrator.

## Deployment procedure

1. **Create and verify a pre-deployment backup before changing the database.** The project is intended to remain on the $0/month setup, so do not assume daily downloadable backups are available: Supabase documents daily managed backups for Pro, Team and Enterprise plans, and recommends regular CLI exports for Free projects. The CLI dump runs `pg_dump` in Docker, so perform this step on a computer with Docker and the Supabase CLI installed. From the Supabase Dashboard, copy the connection string for `logistics-automation-dev` (prefer the Session pooler unless the network supports IPv6), then set it privately as `DB_URL` in the terminal. Run these three commands to export roles, schema and data separately:

   ```bash
   supabase db dump --db-url "$DB_URL" -f roles.sql --role-only
   supabase db dump --db-url "$DB_URL" -f schema.sql
   supabase db dump --db-url "$DB_URL" -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
   sha256sum roles.sql schema.sql data.sql
   ```

   Store the three files and checksum outside the repository in a private location, verify they are non-empty/readable, and do not share the connection string, database password, access token or service-role key in chat. Supabase CLI dumps exclude managed `auth` and `storage` schemas and Storage object bytes. The latest inventory found two Auth user records, which are not included in the standard CLI dump; the eight planned migrations do not alter Auth user rows, but a full-project disaster-recovery plan must separately account for Auth users/settings and Storage configuration/objects. At the latest read-only inventory, all four existing private buckets had zero objects, but recheck immediately before deployment. See [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups), [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) and [Supabase CLI db dump](https://supabase.com/docs/reference/cli/supabase-db-dump).
2. Do not use `supabase db reset` against the remote project.
2. Work from the repository root containing `supabase/migrations/`.
3. Install/use the Supabase CLI and authenticate with a Supabase access token. Do not put the access token, database password, service-role key or secret key in the repository.
4. Initialize CLI project configuration if this repository has none. This repository currently has the migration directory but no `supabase/config.toml` or `supabase/config.jsonc`.
5. Link only the verified project ref above.
6. Compare local and remote migration history. Confirm the remote side is through Phase 58 and that the six files above are the only pending active migrations. Do not use `migration repair` to make a missing migration appear applied.
7. Run the CLI's remote dry-run for `db push`; inspect the exact pending migration list. Do not proceed if it includes an unexpected migration, an archived Phase 46 file, or a destructive operation.
8. Apply the pending migrations to the linked development project in timestamp order. Run only one deploy at a time.
9. Run `supabase/verify_phases_57_99.sql` against the same project and inspect every returned row. Every required table, function, grant, RLS flag and private bucket check must pass.
10. Re-list remote migrations and confirm all eight pending versions are recorded in addition to the already-applied Phase 57–58 versions.
11. Run Supabase Security, Performance and Health issue checks. Resolve critical findings and review warnings before enabling any worker.

Supabase CLI v3 changed remote-target behavior and now defaults many commands to local. Check the installed CLI version and each command's `--help`; use the documented remote-target flag for that installed version. Do not blindly copy an old CLI command that might target the local stack or a different project.

## Required project settings and runtime configuration

- Keep `prospect-demo-documents` private. Never add a public read policy or browser upload policy.
- Keep `shipment-documents`, `shipment-outputs`, `shipment-schemas` and `format-samples` private.
- Keep the Supabase service-role/secret key server-side only. The browser receives only the anon/publishable key.
- Enable Supabase Auth leaked-password protection in the project's Auth password/security settings. At inspection, the Security Advisor reported this protection disabled.
- Add the verified platform administrator Auth UUID(s) to Render's `PLATFORM_ADMIN_USER_IDS` environment variable. Do not use email addresses in this allowlist.
- Set `SUPABASE_URL` to this project's URL and `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` only in the appropriate server environments. Never commit real credentials.
- Configure a private ClamAV endpoint for `CLAMAV_HOST` and `CLAMAV_PORT`; keep `REQUIRE_DOCUMENT_SECURITY_SCAN=true`. Uploads must fail closed until scanning is healthy.
- Keep `ENABLE_DEMO_PROCESSING=false` until the scanner, complete processing pipeline, representative test documents, recovery checks and release gates are verified. Do not deploy a paid worker early.
- The default `render.yaml` intentionally provisions only the Free API service. The paid background worker is excluded from the Blueprint; create it separately only after all live workflow/recovery tests pass, the monthly price is reviewed, and the owner explicitly approves that cost.
- No Supabase Edge Function, cron job or public Storage policy is required by these migrations. Scheduled recovery/expiry work is invoked by the existing application worker; that worker remains disabled for demo processing by default.

## Verification and release boundaries

The SQL verification file checks database objects and grants only. It does not prove that live Storage uploads/downloads, signed URLs, RLS isolation, malware scanning, Render worker recovery, OCR accuracy or backup restoration work. Those require integration tests with the actual service credentials and representative, authorized documents.

Do not claim 99% accuracy/reliability based on schema installation or unit tests. Do not activate prospect demos or enable demo processing until the remaining operational release evidence is recorded and reviewed.
