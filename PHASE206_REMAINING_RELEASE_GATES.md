# Phase 206 — Remaining release-gate closure assessment

Date: 29 December 2026
Baseline: Phase 204 Demo Centre source archive, audited in Phase 205.

## Changes made

- No application behaviour, database migration, credential, Render service, or production data was changed.
- This phase records the remaining gates with direct source evidence so they are not misrepresented as code-only tasks.

## Gate-by-gate result

| Gate | Result | Evidence / next required action |
|---|---|---|
| Reproducible npm install | BLOCKED | `package.json` pins the direct Supabase SDK to `2.57.0`, but `package-lock.json` is absent. `npm install --package-lock-only --ignore-scripts --no-audit --no-fund` timed out in this environment. Generate the lockfile with registry access in a trusted environment, then verify `npm ci` on a clean checkout. Do not hand-author a lockfile. |
| Test process exit | NOT FIXED | The test assertions complete with 760 passing, 0 failing and 1 skipped when `--test-force-exit` is used. The ordinary runner does not terminate within 35 seconds. This environment did not isolate the remaining active handle. `--test-force-exit` is a diagnostic workaround, not a lifecycle fix. |
| Browser E2E | BLOCKED | The source archive contains no Playwright/Puppeteer dependency or committed authenticated browser E2E harness. The previous browser smoke record is mocked and does not constitute authenticated E2E. Add browser tooling only after dependency installation is possible; run against an isolated staging URL with separate platform-admin, company-admin and employee accounts. |
| Worker service | NOT DEPLOYED / SOURCE GATE | `render.yaml` explicitly excludes the background worker pending release and cost gates. README says the worker is not deployed. A separately deployed worker must be configured and tested before processing is enabled. |
| Private malware scanner | NOT CONFIGURED / SOURCE GATE | `.env.example` requires a private `CLAMAV_HOST`; README states it is not configured. Keep document processing fail-closed. Configure a private scanner endpoint and test clean, infected, unavailable and timeout outcomes. |
| Tenant isolation and RLS | NOT LIVE-ACCEPTED | Historical source tests are not a substitute for two independent live tenants. Run positive and negative API, RLS, storage, signed URL, job, export and staff permission tests in staging. |
| Provider integrations | NOT LIVE-ACCEPTED | Gmail, Microsoft Graph and Meta require authorized provider setup, callbacks and test accounts. Verify delivery, replay, renewal and revocation before claiming operational readiness. |
| Document benchmark | PARTIAL / SKIPPED TEST | The Certificate of Origin benchmark test is skipped because the external PDF is absent. The exact dataset archive was not found in the current Library search. Place the approved benchmark files in the documented dataset directory and run all six dataset verification scripts. |
| Uganda output acceptance | NOT VERIFIED | Obtain customer-approved ASYCUDA declaration/message type, matching XSD and code lists, and customer CSV template. Validate generated outputs against those exact artifacts with qualified review. |
| Recovery | NOT LIVE-ACCEPTED | Perform database and object-storage restore, worker retry/dead-letter recovery, and rollback rehearsal in staging. |

## Test evidence carried forward

- Source syntax check: 279 JavaScript files, zero syntax failures.
- Node test suite: 761 discovered, 760 passed, zero failed, one skipped when forced exit is enabled.
- The skipped test is the external Certificate of Origin benchmark.
- A forced exit does not prove that all resources are correctly closed.

## Release decision

**NOT APPROVED FOR PRODUCTION.** Source-level test assertions pass, but this archive cannot establish live browser, tenant-isolation, scanner, worker, provider, benchmark, or recovery acceptance. Do not enable real document processing or onboard a paying customer for live shipment processing until the relevant gates are independently verified.

## Required external access to finish

1. A staging URL (not production), plus user-provisioned platform-admin, company-admin, and employee test identities. Passwords must be entered by the user in the browser, never pasted into chat.
2. A staging Supabase project with two disposable tenants and permission to run verification queries/migrations.
3. Render access to create/configure the worker and private scanner networking, plus approved cost authorization.
4. Provider sandbox/test credentials and callback configuration for Gmail, Microsoft Graph and Meta.
5. The exact document benchmark dataset and customer-approved Uganda output specification.

No secrets should be committed to this repository or included in the ZIP.
