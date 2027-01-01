# Phase 208 — Phase 1 Shared Admin Foundation

**Baseline:** Phase 207 archive, with Phase 0 repair changes retained.  
**Scope:** Shared platform-admin error messages, safe status/busy helpers, and hash-based navigation foundation.  
**Deployment:** Not deployed. No Supabase, Render, GitHub, or provider state changed.

## Changes

- Added `public/admin/errors.js` with a central allowlisted mapping for known platform, onboarding, consent, demo, and conversion errors. Unknown uppercase internal error codes are converted to a generic safe message; ordinary server messages are bounded to 500 characters.
- Added `public/admin/ui.js` with text-only status rendering, accessible alert/status roles, busy button state restoration, and first-invalid-field focus support.
- Added `public/admin/router.js` with an explicit route allowlist, URL hash state, browser back/forward support, and a safe fallback to Overview.
- Loaded shared modules before `public/admin.js`, registered each file in the explicit static asset allowlist, and connected existing page navigation to the router.
- Connected API and login errors to the central error catalogue without changing server authorization or response contracts.
- Corrected the Phase 0 report's focused regression count to 24.

## Verification

- `npm test`: 770 tests discovered at the Phase 1 checkpoint, 769 passed, zero failed, one skipped (external benchmark fixture absent).
- `npm run check`: 281 JavaScript files checked, zero syntax failures.
- Focused Phase 0 / demo regression tests: 24 passed, zero failed.
- Phase 1 shared-admin foundation tests: included in the full suite; runtime coverage includes error mapping, text-safe status output, busy-state restoration, route allowlisting, hash navigation and explicit asset registration.

## Limits

- Existing admin functionality remains in the established `public/admin.js` application. This phase establishes shared primitives and stable navigation without a risky full rewrite.
- Company onboarding and Demo Centre flows are not redesigned in this phase.
- Browser automation, 320px device testing, screen-reader testing and live database-backed journeys have not been performed.
- Phase 0's fresh PostgreSQL migration runner has not been executed in this environment; the GitHub Actions PostgreSQL job must pass before any migration rollout.
