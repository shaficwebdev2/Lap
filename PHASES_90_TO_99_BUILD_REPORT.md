# Phases 90–99 source build report

**Build date:** 12 December 2026  
**Baseline:** Phase 78–89 full source tree  
**Scope:** Prospect Demo Centre release controls, not production tenant shipment processing.

## Implemented in source

- Phase 90: prospect-scoped versioned CSV/XML profiles (demo editor accepts a single-file local XSD), XSD hash verification and offline validation, human-decision gate for every extracted field, immutable watermarked preview records and explicit side-effect flags.
- Phase 91: report API based on observed document/run/latest-decision/preview/usage records, including human-review coverage; accuracy/correctness remain unclaimed and null until labelled truth data exists.
- Phase 92: bounded quota policy, atomic quota triggers for uploads/bytes/jobs/previews/pages, hourly upload throttling and admin policy controls.
- Phase 93: reasoned pause/resume/close/expire, legal hold, retention review schedule and expiry maintenance; no permanent deletion.
- Phase 94: explicit conversion to a fresh production tenant with a confirmed, unlinked Auth owner and reason; no demo files copied and no transfer workflow implied.
- Phase 95: release evidence ledger and gate categories for isolation, recovery, E2E, security, privacy, operations, backup/restore, cost and release.
- Phase 96: immutable consent snapshots across demo documents/jobs/runs/previews, expired job lease reclamation, consent/scope revalidation, pending-upload hash/size verification and malware rescan, page quota and runtime guard.
- Phases 97–99: acceptance evidence interface and final release gate; activation and live customs submission remain explicitly false.

## Files added/changed

- `supabase/migrations/20261212200000_phases_90_to_99_demo_release_controls.sql`
- `src/http/platform-demo-release-api.mjs`
- `src/server.mjs`
- `src/services/demo-processing-worker.mjs`
- `src/worker.mjs`
- `public/review.html`
- `public/review.js`
- `test/phases-90-to-99-demo-release.test.mjs`
- `docs/PHASES_90_TO_99_BUILD_NOTES.md`
- `docs/PHASES_78_TO_99_BUILD_PLAN.md`
- Updated README, migration notes and delivery manifest.

## Verification status

- Targeted phase-contract test file: 10 tests, all passing.
- `npm run check`: passed.
- Full `npm test`: **529 total; 528 passed; 0 failed; 1 skipped**. The skipped Certificate of Origin benchmark still needs its external PDF.
- SQL syntax/transaction execution: not performed; no PostgreSQL parser/server is available in the build container.
- Supabase migration: not applied.
- Live RLS/Storage/signed URL/ClamAV/worker/backup/restore/load tests: not performed.
- `ENABLE_DEMO_PROCESSING=false`; no paid Render worker deployed.

## Release blockers

1. Review and apply the migration only after reconciling remote migration history and taking a backup.
2. Configure and verify the private ClamAV scanner.
3. Provide prospect-authorized documents and independently verified expected field values.
4. Obtain actual prospect CSV template and XML/XSD bundle; no ASYCUDA compatibility is assumed.
5. Run live cross-demo and demo-to-production negative isolation tests, crash recovery, load and backup/restore drills.
6. Record real evidence for every Phase 95–99 release gate.

**Conclusion:** source implementation is in place for Phases 90–99, but this is not a production release. The release gate must remain blocked until all external evidence and live tests pass.

## Supabase deployment preparation (12 December 2026)

The connected `logistics-automation-dev` project (`luwkgniqmyqrktjubdwi`) was inspected. It is healthy and its remote migration history ends at Phase 54. The pending migrations for Phases 57–99 are present locally but have not been applied. The four existing Storage buckets are private; the required `prospect-demo-documents` bucket is absent and is created by the Phase 78–84 migration. No remote database change was made during this preparation.

Added `SUPABASE_REMOTE_DEPLOYMENT_RUNBOOK.md` and `supabase/verify_phases_57_99.sql` to document the exact migration order and post-deployment checks. Supabase Auth leaked-password protection is currently disabled according to the project's Security Advisor and must be enabled in Auth settings. Live Storage, RLS, scanner, worker and restore tests remain required after migrations are deployed.
