# Phase 144 — PWA hardening and installation UX

## Scope
Built on the Phase 143 source. This phase hardens the existing single Lap PWA; it does not replace the application or change company/admin business workflows.

## Changes
- Scoped service-worker cache cleanup to cache names owned by Lap (`lap-pwa-shell-*`); unrelated origin caches are preserved.
- Made private routes (`/api`, `/review`, `/admin`, `/oauth`, `/webhooks`, `/uploads`, `/storage`) network-only. An offline private-page navigation receives the public offline notice; authenticated content and customer files are never cached.
- Scoped every cache lookup to Lap's own cache to prevent cache collisions with other applications on the same origin.
- Kept the public landing page limited to company sign-in. `/admin` is not linked or included in PWA shortcuts.
- Added distinct `any` and `maskable` PNG icon purposes and registered the maskable icon route.
- Added installation guidance for Android, iOS Safari and desktop Chrome/Edge, plus live online/offline status messaging.
- Hardened install prompt handling and registered/updated the service worker only in secure contexts.
- Added service-worker behavior tests using a mocked CacheStorage/fetch environment.

## Verification
- Targeted PWA tests: 11 passed after implementation.
- The broader application suite and syntax checks are run separately before packaging.
- A real browser/device install test and visual acceptance have not been performed in this environment. PWA installation behavior can vary by browser and must be confirmed on the target devices.

## Security boundary
The service worker caches only the public shell. Company pages, private platform administration, APIs, OAuth/webhooks and customer files are never placed in the offline cache. The offline page is informational only and does not provide offline access to authenticated data.

## Release status
Phase 144 implementation is complete subject to the verification results recorded with the delivered archive. This is not production certification and does not close the wider release gates listed in the Phase 142 acceptance report.

### Recorded verification results
- `npm run check`: 238 JavaScript files syntax-checked; 0 failures.
- `npm test`: 687 tests total; 686 passed, 0 failed, 1 skipped (the existing external Certificate of Origin benchmark fixture is not present).
- Manifest JSON, all declared PNG icon dimensions/files, and CSS brace balance checks passed.
- ZIP integrity check passed after packaging.
