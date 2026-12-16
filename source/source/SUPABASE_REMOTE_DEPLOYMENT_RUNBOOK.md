# Supabase remote deployment — Phases 57–102

## Target verified

- Project: `logistics-automation-dev`
- Project ref: `luwkgniqmyqrktjubdwi`
- Region: `eu-west-1`
- PostgreSQL: `17.12.0.002`
- Status at inspection: `ACTIVE_HEALTHY`
- Remote migration history rechecked on 14 December 2026: all eight deployment groups through Phase 102 are applied; latest version `20261214090901` (`phase_102_manual_upload_scan_handoff`).

Do not use this runbook against `wifi-voucher-production`, `scholarbase-production`, or any other project.

## Remote state discovered

The following private buckets already exist and must be preserved:

- `shipment-documents` — private, 50 MiB limit.
- `shipment-outputs` — private, 50 MiB limit.
- `shipment-schemas` — private, 5 MiB limit.
- `format-samples` — private, 50 MiB limit.

The `prospect-demo-documents` bucket now exists as private with a 50 MiB limit. The post-deployment read-only inventory confirms all five buckets contain zero objects. Storage object bytes are not included in a PostgreSQL logical dump. The demo bucket deliberately has no authenticated-user Storage policy; the trusted server uses the server-only Supabase key and performs the consent, workspace, scan and path checks.

The Phase 59–102 tables are now present, RLS-enabled and verified. Phases 57 and 58 remain recorded under their existing remote versions. All eight new migration groups are recorded in the remote migration ledger. No tenant or shipment rows, Auth users beyond the two existing accounts, or Storage objects were changed by these migrations.

## Applied migration ledger

The following eight rebuilt migration groups were applied in timestamp order and recorded remotely:

1. `20261214090601_phases_59_to_71_rebuilt_ordered`
2. `20261214090814_phases_72_to_77_rebuilt_case_expression`
3. `20261214090828_phases_78_to_84_prospect_demo_foundation`
4. `20261214090834_phases_86_to_87_demo_processing`
5. `20261214090841_phases_88_to_89_demo_review`
6. `20261214090849_phases_90_to_99_demo_release_controls`
7. `20261214090854_phase_101_supervisor_review_permissions`
8. `20261214090901_phase_102_manual_upload_scan_handoff`

Phase 57 and 58 remain recorded remotely as `20261212190201` and `20261212190251`. Local migration filenames in this archive have been aligned with the remote versions. Do not reapply the old filenames or use `migration repair` to conceal schema drift. Phase 46 invitation SQL remains archived and intentionally unapplied.

## Deployment outcome and verification

- All eight migration groups applied successfully to `logistics-automation-dev`.
- A Phase 59–71 ordering defect was corrected: `calibration_bins` is now declared on table creation instead of altering a table before it exists.
- A Phase 72–77 PL/pgSQL parse defect was corrected by parenthesizing the `CASE` expression used in the delimiter comparison.
- All 31 expected new tables are present and have RLS enabled.
- All five Storage buckets are private and retain their configured size limits; all five currently contain zero objects.
- Required platform/demo/tenant RPCs are service-role-only; the demo RLS policy inventory returned no authenticated-user demo policies.
- Phase 101 supervisor role-permission matrix passed all 10 checks.
- Supabase Health advisor returned no findings. Security advisor reported leaked-password protection disabled and informational RLS-without-policy notices for service-only tables. Performance advisor reported unindexed foreign keys and unused-index notices; review and tune before production load.
- No database backup was taken before this deployment, at the owner's explicit direction. Current remote inventory: 2 Auth users, 0 tenants, 0 shipments, 0 Storage objects. The migrations did not modify Auth user rows.

The SQL verification does not prove live Storage upload/download, signed URLs, two-tenant RLS isolation, malware scanning, worker recovery, OCR accuracy or database/Storage restoration. Those still require integration and acceptance testing.

## Required project settings and runtime configuration

- Keep `prospect-demo-documents` private. Never add a public read policy or browser upload policy.
- Keep `shipment-documents`, `shipment-outputs`, `shipment-schemas` and `format-samples` private.
- Keep the Supabase service-role/secret key server-side only. The browser receives only the anon/publishable key.
- Enable Supabase Auth leaked-password protection in the project's Auth password/security settings. The post-deployment Security Advisor still reports this protection disabled.
- Add the verified platform administrator Auth UUID(s) to Render's `PLATFORM_ADMIN_USER_IDS` environment variable. Do not use email addresses in this allowlist.
- Set `SUPABASE_URL` to this project's URL and `SUPABASE_ANON_KEY` / `SUPABASE_SERVICE_ROLE_KEY` only in the appropriate server environments. Never commit real credentials.
- Configure a private ClamAV endpoint for `CLAMAV_HOST` and `CLAMAV_PORT`; keep `REQUIRE_DOCUMENT_SECURITY_SCAN=true`. Uploads must fail closed until scanning is healthy.
- Keep `ENABLE_DEMO_PROCESSING=false` until the scanner, complete processing pipeline, representative test documents, recovery checks and release gates are verified. Do not deploy a paid worker early.
- The default `render.yaml` intentionally provisions only the Free API service. The paid background worker is excluded from the Blueprint; create it separately only after all live workflow/recovery tests pass, the monthly price is reviewed, and the owner explicitly approves that cost.
- No Supabase Edge Function, cron job or public Storage policy is required by these migrations. Scheduled recovery/expiry work is invoked by the existing application worker; that worker remains disabled for demo processing by default.

## Verification and release boundaries

The SQL verification file checks database objects and grants only. It does not prove that live Storage uploads/downloads, signed URLs, RLS isolation, malware scanning, Render worker recovery, OCR accuracy or backup restoration work. Those require integration tests with the actual service credentials and representative, authorized documents.

Do not claim 99% accuracy/reliability based on schema installation or unit tests. Do not activate prospect demos or enable demo processing until the remaining operational release evidence is recorded and reviewed.
