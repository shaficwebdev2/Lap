# Lap — Phases 149–152 Build Delivery Report

**Build base:** Phase 148 complete source archive  
**Delivery date:** 2026-12-16  
**Scope:** company-workspace completion audit, worker/scanner/provider activation readiness, security/browser acceptance readiness, final release/recovery certification.

## Implemented in this delivery

1. Added `src/services/worker-heartbeat.mjs` with strict worker identity/status validation and a boolean-only capability allowlist.
2. Updated `src/worker.mjs` to persist a startup heartbeat, refresh it every 30 seconds, and attempt a stopped heartbeat on shutdown.
3. Added `supabase/migrations/20261216120000_phase_150_worker_heartbeat_and_release_evidence.sql`. The heartbeat table is RLS-enabled, inaccessible to `anon` and `authenticated`, and writable only by `service_role`.
4. Extended platform processing observability to return heartbeat freshness and configured capability flags, without presenting heartbeat as proof of successful OCR, scanning, or delivery.
5. Added a responsive worker-liveness panel to the platform processing console.
6. Added heartbeat payload, persistence, failure, and migration-security tests.
7. Added `PHASE149_152_COMPLETION_AND_RELEASE_RUNBOOK_2026-12-16.md` with live acceptance and recovery gates.

## Verification

- `npm test`: **699 tests; 698 passed; 0 failed; 1 skipped**. The skipped test requires the external Certificate of Origin benchmark PDF.
- `npm run check`: **243 JavaScript files syntax-checked; 0 failed**.
- `npm run release:preflight`: **BLOCKED**, as expected in this environment. Required Supabase secrets, scanner host, Gmail/Microsoft/Meta provider configuration, and package lockfile are not present.
- `npm install --package-lock-only --offline`: could not resolve `@supabase/supabase-js` because registry metadata is not cached. No synthetic lockfile was fabricated.

## Required before production

- Apply the new migration and verify worker heartbeat records in the intended Supabase project.
- Deploy the worker and private ClamAV service on Render; verify clean, infected, timeout and scanner-unavailable paths while fail-closed scanning remains enabled.
- Configure Gmail, Microsoft Graph, Meta WhatsApp and OCR only with customer consent and actual provider credentials; test real webhook delivery, renewal and retries.
- Complete authenticated browser acceptance on phone, tablet and desktop, including employee login and role matrix.
- Run adversarial two-tenant API, RLS, storage, signed-URL, output and worker tests.
- Complete labelled Ugandan document accuracy benchmark, accepted ASYCUDA XSD/code-list validation and customer-approved CSV sample validation.
- Generate and commit the npm lockfile in a network-enabled trusted build environment; run clean `npm ci`.
- Complete database/object-storage backup and restore drill, load/concurrency test, worker crash/retry test, and reconcile GitHub source SHA, Render deployed SHA and Supabase migration head.

## Deployment status

No GitHub push, Render deploy, or Supabase migration application was performed. This delivery is source code plus verified local tests. Production remains gated until the external prerequisites above have evidence.
