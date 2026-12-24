# Phase 204 — Demo Centre workflow repair

## Baseline
Built on the Phase 203 delivery, which itself is based on the authoritative Phase 202 codebase. No older codebase was substituted.

## Defects addressed
- Demo Centre previously rendered prospect rows without explicit row actions. It relied on clicking arbitrary table rows and positional lookup into a separately filtered prospect array.
- Demo Centre did not provide its own refresh action and inherited Prospect CRM search/status filters, so eligible prospects could disappear from the demo inventory.
- Demo workspace provisioning had a server activation endpoint and database guards, but no visible activation action in either Demo Centre or the prospect detail workspace. Newly provisioned workspaces could remain in `provisioning`, preventing uploads and further demo work.

## Changes
- Added explicit `Open prospect`, `Manage demo`, and conditional `Activate workspace` actions.
- Added a Demo Centre refresh control and direct Prospect CRM entry point.
- Added an independent, unfiltered, keyset-paginated prospect inventory for Demo Centre (bounded at 5,000 records; it fails visibly rather than silently truncating beyond that bound).
- Added activation controls to both Demo Centre and prospect detail workspace. The action calls the existing platform-admin-only activation endpoint; it does not bypass database checks.
- Preserved server-side checks for provisioning state, workspace expiry, private storage bucket readiness, active consent and required consent scopes.
- Kept malware scanning and demo-worker readiness as separate upload/processing gates. Activating a workspace does not claim that scanning or processing is configured.
- Added Phase 204 regression tests for the UI actions, independent inventory, activation path and server/database guard contracts.

## Verification
- `npm test`: 761 total, 760 passed, 0 failed, 1 skipped (external certificate-of-origin benchmark PDF is not present).
- `node scripts/check-source.mjs`: 279 JavaScript files syntax-checked, 0 failures.
- `node --check public/admin.js`: passed.

## Scope and release status
- No database migration was added; this phase exposes an existing activation endpoint and guarded database RPC in the platform-admin UI.
- No live Supabase or Render changes were made. Live activation, upload and worker processing still require environment-level acceptance with the private storage bucket, malware scanner and demo worker configured.
- Demo output remains watermarked and isolated; it is not customs submission or production data.
