# Lap Codebase Delivery — Phase 148

Date: 16 December 2026

This archive is the complete working source tree based on the Phase 146 codebase, with Phase 148 platform reporting and operational visibility changes applied. The Phase 147 audit is included under `docs/audits/`.

## Verification performed

- `npm test`: 694 tests, 693 passed, 0 failed, 1 skipped.
- `npm run check`: 240 JavaScript files syntax-checked, 0 failed.

## Important release limitations

This is a verified source-code delivery, not a production release certification. No GitHub push, Render deployment, live Supabase mutation, authenticated browser acceptance, adversarial two-tenant live test, provider live test, worker/scanner deployment, or backup-restore certification was performed in this build session.

The external Certificate of Origin PDF benchmark remains skipped because its source dataset is not included. The release preflight requires deployment secrets and provider/scanner configuration. Do not enable document processing or external integrations until the scanner, worker, credentials, and end-to-end checks have passed.

## Local setup

1. Use Node.js 22 or later.
2. Copy `.env.example` to `.env` and fill only the required values from your own Supabase/Render configuration. Never commit `.env`.
3. Install dependencies using `npm install` (a reproducible lockfile is not included in this archive).
4. Run `npm test` and `npm run check`.
5. Review `BUILD_ENVIRONMENT_READINESS.txt`, `PHASE139_FINAL_RELEASE_RECONCILIATION_2026-12-15.md`, `PHASE147_ADMIN_AND_REVIEW_UNFINISHED_FEATURE_AUDIT_2026-12-16.md`, and `PHASE148_PLATFORM_REPORTING_AND_OPERATIONS_COMPLETION_2026-12-16.md` before deployment.
