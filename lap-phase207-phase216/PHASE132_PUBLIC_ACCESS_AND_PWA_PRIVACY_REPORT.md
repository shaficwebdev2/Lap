# Phase 132 — Public PWA access and admin visibility correction

Date: 15 December 2026
Base: Phase 131 PWA build, preserving the existing application source.

## Changes
- Removed the platform-administration card and all admin-facing language from the public PWA landing page.
- Public landing page now presents only the company workspace sign-in route (`/review`).
- Kept the existing `/admin` application route and its existing authorization implementation unchanged; it is no longer advertised from the client-facing PWA.
- Updated PWA regression tests to assert that the public page does not expose an admin link or administrator-facing copy.
- No company workspace, platform-admin application, authentication, database, migration, or service-worker cache behaviour was replaced.

## Security boundary
Hiding a link is not authorization. The existing `/admin` APIs and UI must continue to enforce platform-admin authentication and authorization server-side. This phase does not claim to make the admin route undiscoverable or replace its existing access controls.

## Verification
Pending test execution in this build.

## Verification results
- `node --test test/pwa-shell.test.mjs test/server-routing.test.mjs`: 8 tests passed, 0 failed.
- `node scripts/check-source.mjs`: 223 JavaScript files syntax-checked, 0 failures.
- `npm test`: 617 tests total, 616 passed, 0 failed, 1 skipped. The skipped Certificate of Origin benchmark requires the external reference PDF dataset.
- No live Auth/browser test, Supabase mutation, GitHub push or Render deployment was performed.
