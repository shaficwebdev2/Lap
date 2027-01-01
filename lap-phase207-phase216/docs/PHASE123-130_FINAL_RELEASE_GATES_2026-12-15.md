# Phases 123–130 — final release-gate assessment

Date: 15 December 2026  
Source baseline: `phase116-122-company-platform-operations.zip`  
Scope: source-side hardening and evidence-based release readiness. This report does not claim a live deployment or customer acceptance.

## What was completed in this source build

### Phase 123 — security regression hardening (source-side)
- Added regression assertions for the Phase 59–71 tenant telemetry RLS loop and permission-restricted internal telemetry policies.
- Added checks that platform control-plane tables have RLS and are revoked from `anon`/`authenticated`, with server-only `service_role` grants.
- Added private Storage bucket checks, including the prospect-demo bucket migration definition.
- Added immutable tenant object-key and traversal rejection checks.
- Replaced the hand-maintained syntax-check command with a recursive checker covering JavaScript under `src`, `public`, `test`, and `scripts`.

**Still required:** execute adversarial two-tenant tests against the actual deployed Supabase schema, including Storage signed URLs, RPC grants, service-role boundaries and tenant A/B attempts. Static migration assertions are not a live isolation certification.

### Phase 124 — processing reliability (source-side)
- Verified the worker defaults `REQUIRE_DOCUMENT_SECURITY_SCAN` to required unless explicitly disabled.
- Verified intake fails closed if scanning is required but no scanner is configured.
- Preserved the free API-only Render Blueprint; it does not provision the paid worker.
- Existing code and tests cover leases, heartbeats, retry backoff, idempotency, dead-lettering and scanner error handling.

**Still required:** configure a private ClamAV-compatible scanner, deploy a worker only after explicit cost approval, then run real queue crash/restart, duplicate delivery, retry exhaustion, expired lease and recovery tests. The worker is not proven operational in the live environment.

### Phase 125 — OCR/extraction accuracy
- Existing extraction and calibration code retains source evidence and separates OCR confidence from field correctness.
- Existing calibration evaluation supports held-out metrics and a dataset digest.

**Blocked:** no permissioned Ugandan customer benchmark bundle with independently verified field-level ground truth was supplied in this build. No accuracy percentage is asserted. The Certificate of Origin external benchmark test remains skipped when its PDF is absent.

### Phase 126 — Uganda ASYCUDA XML and CSV acceptance
- Existing XML generation and XSD bundle validation remain available; output generation is download-only.
- V1 automatic ASYCUDA submission remains absent.

**Blocked:** no authoritative Uganda target-message XSD bundle, code lists, field dictionary, version details, or accepted Uganda XML sample is present. Generic XSD success is not proof of URA/ASYCUDA acceptance. Do not enable a production Uganda profile until the exact contract is supplied and independently checked.

### Phase 127 — browser end-to-end verification
- Static UI regression tests check assets, IDs, accessibility landmarks, focus visibility and narrow-screen layout.

**Blocked:** this environment has no authenticated browser E2E harness or authorized test tenant/accounts. Source tests do not prove every browser button works against live APIs and Storage.

### Phase 128 — load and recovery testing
- Source contains bounded upload, concurrency controls, job leases and retry limits.

**Blocked:** no isolated staging environment, seeded tenant dataset, load generator/runtime, or approved load profile is available here. Do not run load tests against production.

### Phase 129 — deployment reconciliation
- The Render Blueprint remains auto-deploy-off and API-only. The paid worker remains excluded.
- Added a release preflight command that reports missing configuration by variable name only and never prints secret values.

**Blocked:** the exact intended GitHub commit, Render service/repository linkage, live environment variables, Supabase migration inventory and live Storage inventory were not re-queried or reconciled during this build. No deploy or migration was performed.

### Phase 130 — release readiness
- Added this gate report and a command-level preflight.

**Blocked:** live backup and Storage export/restore drill, provider tests, scanner validation, customer benchmark, Uganda XML acceptance, incident ownership and pilot acceptance are still outstanding.

## Release decision

**NOT APPROVED FOR UNSUPERVISED PRODUCTION USE.** Source/unit tests passing do not override the external blockers above. Keep document scanning fail-closed. Keep the worker undeployed unless explicitly approved with its recurring cost. Do not process customer data or advertise 99% accuracy until the relevant gates are measured and signed off.

## Commands

- `npm test` — complete automated test suite.
- `npm run check` — recursive syntax check of source, browser scripts, tests and scripts.
- `npm run release:preflight` — checks configuration presence without revealing secret values; expected to remain blocked until the deployment environment is configured.

The preflight is not a network connectivity, database, browser, malware-scan, OCR, or customs acceptance test.
