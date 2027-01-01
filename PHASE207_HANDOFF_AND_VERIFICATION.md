# Phase 207 — Source-side verification and owner handoff

Date: 29 December 2026
Baseline: Phase 204 Demo Centre archive carried forward in Phase 206.

## Work completed in this environment

- Re-inspected the repository root and package scripts. The application source is at repository root (`src/`, `public/`, `test/`, `scripts/`); do not switch to a nested legacy `code/` folder.
- Re-ran `node scripts/check-source.mjs`: 279 JavaScript files checked, zero syntax failures.
- Re-attempted the full Node test suite with serial execution and forced-exit diagnostic mode. The command did not finish within the 60-second execution window in this environment. This is not a passing test result and does not identify the hanging resource.
- Confirmed there is no `package-lock.json` and no cached `@supabase/supabase-js` package sufficient to generate it offline. The prior registry attempt timed out.
- Re-inspected `scripts/release-preflight.mjs`, `scripts/release-acceptance.mjs`, and `render.yaml`. The preflight is a configuration-presence check, not live acceptance. The worker is intentionally excluded from the free Render Blueprint pending release and cost approval.

## Source changes

No application code or deployment configuration was changed. No safe application defect was isolated from the available evidence. A speculative edit to the test runner, worker configuration, authentication, tenant isolation, or processing pipeline would risk masking a defect or changing production behaviour without proof.

## Owner-side steps

1. In Termux, inspect the current checkout before changing anything:
   `cd ~/lap && git status --short && git log -1 --oneline && git remote -v`
2. Confirm the checkout is the intended Lap repository and the expected Phase 204-or-later commit. Do not force-push or overwrite `main` as part of this handoff.
3. With working npm registry access, run:
   `cd ~/lap && npm install --package-lock-only --ignore-scripts --no-audit --no-fund && npm ci --ignore-scripts --no-audit --no-fund`
   Review and commit the generated lockfile only after `npm ci` succeeds.
4. Run:
   `cd ~/lap && npm run check && npm test`
   Save the complete output. If `npm test` hangs, do not use forced exit as the fix; share the last output and runtime details so the open handle can be isolated.
5. Provide a staging URL and create separate disposable platform-admin, company-admin, and employee test identities. Do not send passwords or API secrets in chat.
6. Provide staging-only permission for two disposable tenants, and confirm that tests may create and delete disposable test records.
7. Configure scanner, worker and provider sandbox credentials in their respective dashboards, never in source files or chat. Confirm any paid worker/scanner costs before enabling them.
8. Supply the approved document benchmark and the exact ASYCUDA message type/XSD/code lists plus customer CSV template.

## Safety and release status

- No Render deployment, Supabase migration, database write, provider connection, or production data change was made.
- No credentials were collected or written to the repository.
- Release remains **NOT APPROVED FOR PRODUCTION** until authenticated staging, two-tenant isolation, scanner/worker, provider, benchmark, output, and recovery gates pass.
