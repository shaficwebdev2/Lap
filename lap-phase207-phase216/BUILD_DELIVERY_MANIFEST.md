# Logistics Automation — consolidated source delivery manifest

Build label: Phases 115C–136 company/platform workflow, security and release-gate hardening  
Date: 15 December 2026  
Source baseline: Phase 135 security-audit codebase; preserves Phases 115C–135

## Included

- Complete application source, company `/review` workspace, platform `/admin` workspace, tests, SQL migrations, Render configuration and documentation.
- Phases 115C–122: shipment register, company operations workspaces, outputs, team/integration/audit/processing visibility and platform control-plane integration from the supplied baseline.
- Phase 123 source hardening: additional RLS/privacy/storage-key regression tests and recursive JavaScript syntax checking.
- Phases 124–130 release checks: scanner fail-closed and worker-cost contract tests, extraction-calibration contract checks, XML download-only contract checks, UI regression gate checks, deployment preflight and explicit release blocker documentation.
- `.env.example` with variable names and safe placeholders only; no real credentials.
- `scripts/check-source.mjs`: recursively syntax-checks `.mjs`, `.js` and `.cjs` files under `src`, `public`, `test` and `scripts`.
- `scripts/release-preflight.mjs`: reports missing configuration by variable name without printing secret values.
- `docs/PHASE123-130_FINAL_RELEASE_GATES_2026-12-15.md`: evidence-based release status and remaining external gates.

## Verification performed in this build container

- `npm run check`: passed; 220 JavaScript files syntax-checked.
- `npm test`: **614 total; 613 passed; 0 failed; 1 skipped**.
- The skipped test requires the external Certificate of Origin benchmark PDF; it is not included in this archive.
- `npm run check`: passed; 228 JavaScript files syntax-checked.
- `npm test`: **645 total; 644 passed; 0 failed; 1 skipped**.
- The skipped test requires the external Certificate of Origin benchmark PDF; it is not included in this archive.
- ZIP archive integrity is checked after packaging.

## Explicitly not performed / not claimed

- No GitHub push, Render deployment, Supabase migration, bucket mutation, tenant creation or production setting change was performed.
- No authenticated browser E2E was run; this build environment has no authenticated browser harness or authorized live test tenant.
- No two-tenant adversarial test was executed against the live database or Storage service. Source-level RLS tests are not a live isolation certification.
- No worker was deployed and no paid service was provisioned. `REQUIRE_DOCUMENT_SECURITY_SCAN` remains true by default; a private ClamAV-compatible scanner is not configured here.
- No Gmail, Microsoft Graph or WhatsApp account was connected or tested against a real customer integration.
- No permissioned Ugandan customer benchmark with field-level ground truth was supplied. No OCR accuracy percentage is claimed.
- No authoritative Uganda ASYCUDA XML/XSD, code list, field dictionary or accepted Uganda XML example was supplied. Generic XSD validation does not prove customs acceptance.
- No load/concurrency/failure-injection test against a staging deployment, or database plus Storage backup/restore drill, was run.
- No current live GitHub commit, Render service linkage, Supabase migration inventory or Storage inventory was reconciled in this build.
- `package-lock.json` could not be generated because the exact `@supabase/supabase-js` package metadata is not available in the local npm cache and registry access is unavailable. No lockfile was fabricated.

## Release decision

**NOT APPROVED FOR UNSUPERVISED PRODUCTION USE.** The source test suite passes, but the external live-operation, security, recovery, customer accuracy and Uganda customs acceptance gates remain open. See the Phase 123–130 release-gate report. Do not claim 99% accuracy/reliability, zero data loss, or URA/ASYCUDA acceptance until measured evidence and customer/authority sign-off exist.

## Phase 131 — PWA branding and installation shell (15 December 2026)

- Added branded root entry page linking to the existing company `/review` and platform `/admin` workspaces.
- Added SVG logo/wordmark, 192px and 512px app icons, PWA manifest, install prompt handling, service worker and offline fallback.
- Service worker caches only the public app shell and branding assets; authenticated workspaces, API responses and customer documents are never cached.
- Added `test/pwa-shell.test.mjs`; targeted PWA and server-routing tests pass.
- `npm run check` passes with 223 JavaScript files. The full test suite did not finish within the build execution window, and HTTP smoke testing was blocked because `@supabase/supabase-js` was not installed in this container. See `PHASE131_PWA_BRANDING_AND_INSTALLATION_REPORT.md`.
- No deployment, GitHub push, Supabase mutation or production setting change was performed.


## Phases 132–136 — PWA privacy, workspace audits, security and operational workflow (15 December 2026)

- Phase 132: public PWA landing page exposes only the company workspace; `/admin` remains unadvertised and protected by server-side authorization.
- Phase 133: audited company workspace and added regression coverage for operational screens/actions.
- Phase 134: audited platform administration and corrected malformed/oversized control-plane request error classification; added four tests.
- Phase 135: inventoried 83 public tables created by migrations; all 83 have RLS enabled in source migrations, with dynamic regression coverage. This is not a live database policy certification.
- Phase 136: audited intake-to-output source path and repaired a fail-open risk caused by truncated blocker queries. The shared output gate now refuses CSV/XML generation when more than 2,000 validation issues or 500 open conflicts must be inspected. Added 9 cross-module workflow contract tests and 2 output truncation regression tests.
- Current full suite: 645 total; 644 passed; 0 failed; 1 skipped. Syntax check: 226 JavaScript files; 0 failures.
- `npm run release:preflight` was executed and correctly reports BLOCKED because this build environment lacks Supabase credentials, platform-admin configuration, private ClamAV host, provider OAuth/webhook settings and a package lock. It did not read or print secret values and did not contact/mutate live infrastructure.
- An offline package-lock generation attempt was unsuccessful because package metadata is not present in the local npm cache and registry access is unavailable. No lockfile was fabricated.
- See `PHASE136_OPERATIONAL_WORKFLOW_AUDIT_2026-12-15.md` and `PHASE132_139_COMPLETION_TRACKER.md`.

## Phase 139 — Final release reconciliation (15 December 2026)

- Read-only Supabase reconciliation: project `logistics-automation-dev` is `ACTIVE_HEALTHY`; 97 remote migration versions exactly match 97 local SQL migration files, latest Phase 111. No Phase 132–139 migration was required.
- Live inventory: all inventoried public tables have RLS enabled. Thirty RLS-enabled/no-policy tables were checked and have no direct table privileges for `anon` or `authenticated`. Five Storage buckets exist, all private, with zero objects at check time.
- Supabase Auth advisor still reports leaked-password protection disabled; no Auth setting was changed.
- GitHub connector returned 404 for the named private repository and no accessible repositories for the supplied owner filter; no push occurred.
- Render exposes `My Workspace` and `Shadow`; workspace identity must be confirmed before service inspection. No Render resource was read or changed in this phase.
- See `PHASE139_FINAL_RELEASE_RECONCILIATION_2026-12-15.md`. Overall release remains blocked pending the live acceptance gates listed there.

## Phases 208–216 — Phase 207 baseline, onboarding, Demo Centre and final acceptance (31 December 2026)

- Phase 208: corrected the forward database/API defects from the Phase 207 handoff; added source RPC inventory and a fresh PostgreSQL CI runner.
- Phase 209: added the pending → active/setting-up → live company lifecycle, with separate activation and Go Live evidence gates.
- Phase 210: added one-time temporary owner credentials and mandatory first password change for newly provisioned owner accounts.
- Phase 211: consent withdrawal revokes processing/display scope, cancels queued work and fails closed.
- Phase 212: guided Demo Centre upload, scan, processing and review progression with bounded status polling and explicit failure/retry states.
- Phase 213: added private page-preview storage and page/field evidence navigation for PDF review.
- Phase 214: replaced raw report JSON with customer-facing results, honest elapsed-time metrics, manual workload estimates, printable presentation and watermarked preview downloads.
- Phase 215: added email-based prospect conversion, retention-safe purge manifest, purge lease, legal-hold race protection, child-first database deletion and minimal audit retention.
- Phase 216: added deterministic source acceptance reporting and explicit production blockers.
- Added `scripts/database-journeys.sql` to exercise a synthetic prospect → consent → upload → processing → review → output preview → conversion → activation → withdrawal → purge journey in disposable PostgreSQL CI.

### Latest local verification

- `npm test`: 821 total; 820 passed; 1 skipped; 0 failed.
- `npm run check`: 295 JavaScript files checked; 0 syntax failures.
- `node scripts/release-acceptance.mjs`: source syntax gate passed; production remains blocked by external acceptance gates.
- Fresh PostgreSQL migration and synthetic journey: authored and wired into GitHub Actions, but not executed in this local container.
- Connected `logistics-automation-dev` migration history ends at Phase 203. Phase 208–215 migrations are pending; none were applied by this work.
- `package-lock.json` remains missing; no lockfile was fabricated.

### Not performed

- No GitHub push, Render deployment, Supabase migration or production setting change.
- No authenticated browser test with two independent tenants, no live worker/scanner test, no live Gmail/Graph/WhatsApp test, no backup restore or rollback rehearsal, and no held-out Uganda accuracy benchmark.
- The Render Blueprint still excludes the always-running worker; demo and production processing remain blocked until a safe worker/scanner deployment is approved.

**Release decision: NOT APPROVED FOR PRODUCTION.** Source tests are not a substitute for database, tenant-isolation, worker, provider, browser, recovery or customer acceptance evidence.

## Phase 217 — Platform Admin company setup and configuration redesign (1 January 2027)

- Replaced the four-step company form with a six-stage customer setup journey covering identity, operating profile, first administrator, document scope, intake channel and final review.
- The wizard uses the existing tenant creation API, then saves the selected operational profile through the existing audited company-configuration API. It does not collect provider credentials or passwords.
- Rebuilt the company configuration workspace with Overview, Company profile, People & access, Document intake, Output formats, Validation and Onboarding destinations.
- Added live overview summaries, an explicit provider handoff to Integrations, structured profile editing and responsive desktop/mobile layouts.
- Exposed the already-stored preferred intake method in the platform tenant registry response so the company workspace displays the selected channel accurately.
- Added/updated regression coverage for the six-stage wizard, workspace destinations, intake preference and asynchronous form reset safety.
- Phase report: `PHASE217_PLATFORM_ADMIN_COMPANY_CONFIGURATION_REDESIGN.md`.

### Phase 217 verification

- `node --check public/admin.js`: passed.
- HTML parser validation: passed.
- `npm run check`: 295 JavaScript files; 0 syntax failures.
- Focused frontend/PWA/platform-admin/async-form tests: 56 passed, 0 failed.
- Tenant admin API tests: 35 passed, 0 failed.
- Platform admin app plus async form tests: 18 passed, 0 failed.
- Full Node suite, run with `--test-force-exit --test-timeout=15000`: 822 total; 821 passed; 0 failed; 1 skipped (external Certificate of Origin benchmark PDF).
- No GitHub push, Render deployment, Supabase migration or live tenant mutation was performed.
