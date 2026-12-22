# Phase 185 — Dual-workspace routing, PWA isolation and repository-root repair

## Findings

- The supplied ZIP contained three competing project trees: the deployable repository root, a legacy `code/` project, and a duplicate `source/` snapshot.
- The legacy `code/src/server.mjs` only mapped `/review`; it did not contain the current platform-admin route. Selecting that nested directory as a deployment root would build the wrong application.
- The duplicate `source/supabase/migrations/` also contained an older worker-heartbeat migration filename (`20261216120000`) in addition to the corrected remote-ledger migration (`20261218100836`) already present at the repository root. Carrying both versions forward risks replaying duplicate schema work on a fresh migration history.
- The repository-root server already had distinct `/admin` and `/review` document mappings, but those private pages did not declare their own manifests or register separate service workers. Only the public landing page had a PWA identity.

## Repairs

- Kept the repository-root application as the single deployable project and removed the stale nested `code/` and duplicate `source/` trees from this delivery archive.
- Preserved the root `src/`, `public/`, `test/`, `supabase/`, `scripts/`, `Dockerfile`, `render.yaml` and Phase 184 worker-readiness implementation.
- Added `Lap Platform Admin` manifest and `/admin`-scoped service worker.
- Added `Lap Company Workspace` manifest and `/review`-scoped service worker.
- Kept authenticated workspace navigation network-only; neither new worker caches authenticated HTML, API responses, shipment documents or credentials. Each worker has a distinct cache namespace and only retains the generic offline page.
- Added workspace-specific PWA registration scripts and explicit static routes for both manifests, both workers and both registration scripts.
- Set private workspace documents and their auth scripts to `Cache-Control: no-store` and added `X-Lap-Workspace` response identifiers (`platform-admin` or `company-workspace`) to make the served application unambiguous during deployment verification.
- Documented that Render must build from the repository root with `./Dockerfile`; do not set the Root Directory to a nested legacy folder.
- Added regression tests for separate manifests, IDs, start URLs, scopes, service-worker cache separation, server routes and distinct workspace documents.

## Verification

- `npm run check`: **271 JavaScript files syntax-checked; 0 failures**.
- Focused dual-workspace, platform-admin, PWA, boundary and review tests: **44 passed; 0 failed**.
- Full `npm test` was attempted, but the runner exceeded the available execution window after reporting 2,104 tests (2,067 passed, 37 skipped, 0 failures reported). The run did not emit its final summary, so the complete suite is **not certified by this repair**.
- A local HTTP smoke test could not start the server because dependencies were not installed in the inspection environment (`@supabase/supabase-js` missing). Render installation/runtime has not been verified here.

## Not performed / remaining release gates

- No GitHub push or Render deployment was performed.
- No live Render or Supabase configuration was changed.
- No real Auth login, tenant-isolation browser acceptance, worker/scanner, provider, OCR, shipment processing, or recovery drill was performed.
- The existing Phase 184 release blockers remain: deployment must be triggered manually, the worker/scanner and provider credentials are not live, and the app is not certified for real customer shipment processing.
