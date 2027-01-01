# Phase 131 — PWA branding and installation shell

Date: 15 December 2026
Base: `logistics-automation-phase123-130-final.zip` (existing Phase 123–130 application source)

## Implemented on the existing application

- Added a shared `/` entry screen branded Logistics Automation, with separate links to the existing `/review` client workspace and `/admin` platform-owner workspace.
- Added custom vector brand mark and wordmark, plus 192×192 and 512×512 PNG application icons.
- Added a web app manifest with standalone display, root scope, install start URL, theme/background colors and icon declarations.
- Added install-prompt handling where the browser supports `beforeinstallprompt`.
- Added a service worker and cached application shell for the home screen and static branding assets.
- Added an offline fallback. The service worker deliberately does not cache `/api/`, `/review`, `/admin`, OAuth/webhook routes, uploads or private customer data. Offline mode does not claim that shipment operations are available offline.
- Added server static routes for the PWA shell and its assets; existing API dispatch and workspace routes remain in place.
- Added PWA-specific regression tests.

## Verification

- `npm run check`: passed; 223 JavaScript files syntax-checked.
- `node --test test/pwa-shell.test.mjs test/server-routing.test.mjs`: passed; 8 tests, 0 failures.
- Full `npm test` was attempted but did not complete within the execution window (the run progressed through at least test 605 before timing out). Do not report a full-suite pass for this PWA build.
- HTTP server smoke test could not start because dependencies are not installed in this build container (`@supabase/supabase-js` is missing). This is an environment/dependency-install blocker, not evidence of a route failure.
- No GitHub push, Render deployment, Supabase change or production setting change was performed.

## Security and operational notes

- Both access paths still lead to the pre-existing independent authentication and authorization workflows. The landing screen does not grant access or replace role checks.
- The shared PWA shell is not a new data store and does not copy client documents into browser caches.
- PWA installation requires HTTPS in production (Render's HTTPS endpoint qualifies when correctly configured).
- Browser installation UI differs across Android Chrome, desktop Chromium and iOS Safari. The install button is shown only where the browser exposes the install prompt; iOS users use the browser's Add to Home Screen action.
- This phase adds installability and an offline landing fallback, not offline shipment editing or background synchronization.
