# Logistics Automation — source delivery manifest

Build label: Phases 78–99 Prospect Demo Centre source continuation  
Date: 12 December 2026  
Source baseline: Phase 72–77 complete source archive, ZIP integrity checked before modification.

## Included

- Complete application source, existing tests, Supabase migrations, documentation, Dockerfile and Render Blueprint from the Phase 72–77 baseline.
- Phases 78–80: platform-admin Prospect CRM, secure prospect API, pipeline/follow-up management and dashboard UI.
- Phases 81–82: explicit consent records, withdrawal/pause workflow and isolated demo workspaces with no production tenant identity.
- Phases 83–84: private demo storage, file metadata/checksums, bounded upload API, fail-closed malware scanning and quarantine.
- Phase 85: consent-gated document listing and 60-second signed previews with access audit.
- Phases 86–87: durable demo jobs/leases/retries and demo-only worker adapter reusing the production OCR/classification/extraction components. Worker source is integrated but disabled by default.
- Phases 88–89: side-by-side review and append-only, reasoned, revision-bound field decisions.
- Phases 90–99: prospect-specific watermarked CSV/XML preview (single-file local XSD in demo editor), all-field human-decision gate, consent-snapshot pinning, evidence-based report, atomic quotas, lifecycle/legal hold/retention, fresh-tenant conversion, release evidence gate, expired-lease and upload recovery.
- Updated roadmap, Phases 78–99 build plan, detailed Phases 78–89 and 90–99 notes, build reports and verification logs.

## Verification

- Baseline ZIP integrity: passed before modification.
- `npm run check`: passed.
- Automated tests: **529 total; 528 passed; 0 failed; 1 skipped**.
- The skipped Certificate of Origin benchmark still requires its external PDF.
- Final Phase 78–99 ZIP integrity: checked after creation; SHA-256 checksum supplied separately.

## Not performed / not claimed

- New SQL migrations have not been applied to Supabase or verified on a clean isolated PostgreSQL database.
- No live Supabase RLS/Storage, signed URL, scanner or provider integration test was performed.
- `CLAMAV_HOST` is not configured; prospect document upload fails closed until a private scanner is configured.
- `ENABLE_DEMO_PROCESSING=false`; no paid Render worker is deployed or activated.
- No real prospect documents or labelled expected values have been supplied; no extraction accuracy benchmark or 99% claim is made.
- Phase 90–99 source controls are implemented, but SQL migration execution, live isolation tests, real prospect E2E, security/privacy review, backup/restore and cost evidence remain outstanding. The final release gate must stay blocked.
- No live ASYCUDA submission; V1 remains XML/CSV generation and download only.

## Release boundary

This is a tested source continuation, not a production release. Do not apply the migrations or activate the demo worker until the remaining build phases and controlled integration/release checks are complete.

## Supabase deployment assets

- `SUPABASE_REMOTE_DEPLOYMENT_RUNBOOK.md` — verified target project, remote migration gap, exact pending migration order, safe deployment steps and required settings.
- `supabase/verify_phases_57_99.sql` — read-only verification for new tables/RLS, service-role RPC grants and the private demo Storage bucket.
- `supabase/migrations/README.md` — updated remote migration status and deployment warnings.
