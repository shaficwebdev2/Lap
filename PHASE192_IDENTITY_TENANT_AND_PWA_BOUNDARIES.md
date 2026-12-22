# Phase 192 — Identity, Tenant Authorization and PWA Boundaries

## Source outcome
Reaffirmed and regression-tested separate `/admin` and `/review` application identities. Each has a distinct manifest, start URL, scope, registration script and service-worker cache namespace. The workers provide only an offline navigation fallback and do not cache authenticated pages, API payloads or customer documents. Private workspace HTML and JavaScript are served with `no-store`.

Added static-response security headers: `nosniff`, no-referrer, frame denial, restricted cross-domain policy, download hardening and a restrictive Permissions Policy. Existing CSP remains same-origin by default and does not enable inline scripts or eval.

## Authorization principles

- User-scoped Supabase clients retain RLS for tenant-facing reads and permission checks.
- Service-role clients remain server-only and are used only after explicit identity/tenant/permission checks or for controlled worker operations.
- Tenant membership must be active and tenant status must be active.
- UI state, selected tenant IDs and client-side request generations are not authorization controls.

## Verification

- `test/phase-54-tenant-isolation.test.mjs`
- `test/phase-123-security-regression.test.mjs`
- `test/tenant-suspension-guard.test.mjs`
- `test/pwa-shell.test.mjs`
- `test/http-security-headers.test.mjs`

## Remaining acceptance

Use two independent authenticated tenant identities to test guessed IDs, forged tenant IDs, cross-tenant object keys, signed URL replay/expiry, worker claims, account actions, report/export paths, platform-only APIs and browser cache behaviour. This build has not performed that live exercise.
