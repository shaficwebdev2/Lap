# Logistics Automation — build, deployment and reliability checkpoint

Date: 12 December 2026  
Source basis: `logistics-automation-fixed-source-2026-12-12.zip` (updated in this work session)  
Supabase project: `logistics-automation-dev` (`luwkgniqmyqrktjubdwi`)  
Render workspaces inspected: `My Workspace` and `Shadow`

## Changes made in this work session

1. Reconciled deployment documentation with the current remote migration history: Phases 57 and 58 are recorded remotely under versions `20261212190201` and `20261212190251`; six migrations for Phases 59–99 remain pending. Their local Phase 57/58 source filenames have different timestamps and must not be blindly replayed.
2. Corrected `supabase/verify_phases_57_99.sql` to describe six pending migrations and verify all five expected private buckets, including `prospect-demo-documents`, plus a Storage object inventory.
3. Updated the remote deployment runbook with the exact backup requirements. A PostgreSQL logical dump does not contain Storage object bytes; Storage objects must be exported separately if present.
4. Rechecked the connected development database. The four existing private buckets (`shipment-documents`, `shipment-outputs`, `shipment-schemas`, `format-samples`) are private and currently contain zero objects. The `prospect-demo-documents` bucket is absent. Tenants, memberships, integrations, inbound events, documents, shipments and outputs each currently have zero rows.
5. Removed an empty temporary `.sql.tmp` file from the migration directory.
6. Updated the main README, migration README, Phase 57/58 reports and Phase 78–99 roadmap so they no longer claim that Phases 57/58 are pending or that the remote history stops at Phase 53/54.
7. Changed the default Render Blueprint to provision only the Free API service. The paid Starter worker has been removed from the default Blueprint so a routine Blueprint sync cannot unexpectedly create a recurring-cost worker. Worker source remains in the repository and must be deployed separately only after the release and cost gates pass.
8. Added automated tests for migration-runbook consistency, the six pending migration files, all five Storage bucket checks and the worker-cost gate in the Render Blueprint.

## Source verification

- `npm test`: **537 total; 536 passed, 0 failed, 1 skipped**.
- `npm run check`: passed.
- Render YAML parsed successfully with a YAML parser.
- The skipped Certificate of Origin benchmark requires an external reference PDF dataset. It is not a test failure.
- No Docker engine is available in this environment, so a local container build was not performed.
- A `package-lock.json` is still absent. Attempts to generate it with `npm install --package-lock-only` timed out in this environment. The Dockerfile therefore still uses `npm install --omit=dev`, not reproducible `npm ci`; this is a deployment-hardening item.

These are source/unit/static checks. They do not prove browser-to-database workflows, live Storage upload/download, malware scanning, OAuth/webhook delivery, OCR accuracy, concurrency behavior or worker recovery.

## Live Supabase state — read-only recheck

- Project status: `ACTIVE_HEALTHY`; PostgreSQL 17.12.
- Remote migration history: through Phase 58 (`20261212190251`).
- Pending migrations: exactly six — Phases 59–71, 72–77, 78–84, 86–87, 88–89 and 90–99.
- Existing Storage buckets: four private buckets, all with zero objects at the time of the latest check.
- Prospect demo bucket: absent; it must be created by its migration, not manually in isolation.
- Business records: zero tenants, tenant memberships, integrations, inbound events, documents, shipments and outputs. Two Supabase Auth user records exist; their identities/purpose were not inspected. Do not assume the project has no Auth users.
- Supabase Security/Performance/Health checks completed. The only returned issue was the security warning that Auth leaked-password protection is disabled.

## Live Render/GitHub deployment audit

Two Render services with similar names exist in different workspaces; neither proves that the updated Phase 99 archive is deployed:

1. `logistics-automation-api` in the `Shadow` workspace is a Free web service linked to `https://github.com/shaficwebdev2/Lap`, branch `main`. Its latest live commit is `98dddfa5227ffe0241460362460a5d7edfbe84eb`, titled “Initial commit: logistics automation platform (phase 49)”. Auto-deploy is off. Its environment variable names include Supabase URL/keys and the integration encryption key, but the service is linked to the old Phase 49 source. Missing API provider variables include Meta app/webhook secrets, Gmail Pub/Sub and OAuth settings, and Microsoft OAuth/Graph notification settings. Scanner and Google Document AI settings are also absent from this service; those belong on the separately gated worker.
2. `logistics-automation-platform` in `My Workspace` is a separate Free web service linked to `https://github.com/shaficwebdev2/logistics-automation-platform`. Its repository is a single-client `logistics-intake` v0.6.0 pilot/demo, not this multi-tenant Phase 99 codebase. Its visible environment variable names are only `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

No background worker service is currently listed in either workspace.

GitHub access checks:
- `shaficwebdev2/Logistics-automation` returned 404 to the connected GitHub integration.
- `shaficwebdev2/Lap` and `shaficwebdev2/logistics-automation-platform` are readable, but the connected GitHub identity reports `push: false` for both.
- The updated source archive has not been pushed to a repository that the connected Render service can deploy.

**Deployment was intentionally not triggered.** Deploying either current Render service would deploy the wrong codebase. The correct private repository must be made accessible with write permission or the reviewed source must be placed in a new explicitly approved repository and linked to Render. Do not paste repository credentials or secrets into chat.

## Items deliberately not changed remotely

1. No pending database migration was applied. A verified backup/export is still required first. The available Supabase connector does not expose a backup/export action.
2. No demo bucket was created manually.
3. No worker was created or deployed; this avoids recurring Starter-plan charges.
4. No customer tenant or Auth user was invented or created.
5. No Auth security setting was changed. Leaked-password protection must be enabled in Supabase Auth settings before pilot use.
6. No scanner endpoint was configured. Keep `REQUIRE_DOCUMENT_SECURITY_SCAN=true`; unscanned files must remain blocked/quarantined.
7. No provider secrets or OAuth credentials were added or exposed.

## Required owner actions to unblock safe deployment

1. On a computer with Docker and the Supabase CLI, create verified `roles.sql`, `schema.sql` and `data.sql` exports of `logistics-automation-dev` using the commands in `SUPABASE_REMOTE_DEPLOYMENT_RUNBOOK.md`. Store them outside the repository. Record a SHA-256 checksum and verify the files are readable. Recheck Storage object counts immediately before migration; export Storage object bytes separately if any exist. Do not share database passwords or access tokens in chat.
2. Grant the connected GitHub/Render deployment path access to the intended private repository, or confirm the destination repository and its visibility before publishing the updated code. The current `Lap` and `logistics-automation-platform` repositories are not suitable targets for this Phase 99 archive.
3. Enable Supabase Auth leaked-password protection in the project dashboard.
4. Provide a private ClamAV-compatible scanner endpoint through Render's Environment settings; do not send its credentials in chat.
5. Supply authorized owner/test Auth identities and representative logistics documents with verified field-level ground truth, plus the accepted ASYCUDA XML/XSD and client CSV examples.

## Release gates still open

- Apply and verify the six pending migrations, one at a time, after the backup gate.
- Verify live RLS, RPC grants, private buckets and Storage access isolation.
- Complete the fresh-install baseline rehearsal in an isolated project; migration gaps remain a separate bootstrap limitation.
- Complete two-tenant negative-access tests and browser-to-database end-to-end journeys.
- Test email, Microsoft Graph and WhatsApp intake using real authorized test integrations.
- Test scanner fail-closed behavior, quarantine, clean release and source-hash integrity.
- Test duplicate events, retries, leases, concurrent arrivals, dead-letter handling, crash recovery and restoration.
- Benchmark extraction on representative labelled documents and report per-field accuracy/calibration. The 99% target is not yet proven.
- Add a lockfile and verify a reproducible container build.
- Deploy the paid worker only after the above tests and an explicit cost approval.

**Release status: BLOCKED.** The source is more complete and its automated suite passes, but the live system has not yet completed the required deployment and operational verification. Do not claim 99% accuracy, zero document loss or production readiness until measured evidence supports those claims.
