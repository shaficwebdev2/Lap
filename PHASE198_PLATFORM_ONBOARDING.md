# Phase 198 — Platform-Admin Onboarding Lifecycle

## Source outcome
Platform onboarding remains an `/admin`-only workflow. The tenant activation path requires all six onboarding checkpoints to be completed; each update carries evidence/reason and is audited. Company workspace routes do not expose platform onboarding or integration configuration. Initial company administrator provisioning remains distinct from employee lifecycle inside `/review`.

## Verification

- `test/onboarding-review-dashboard.test.mjs`
- `test/tenant-admin-api.test.mjs`
- `test/phase-157-workspace-boundary-and-markup.test.mjs`
- `test/platform-only-notification-config.test.mjs`

## Remaining acceptance

Complete an onboarding simulation with a real prospect and authorized customer contact. Verify evidence at every checkpoint (not just a manually selected status), initial admin access handoff, first sign-in, staff setup, integration verification, sample processing and customer acceptance. A checkpoint must not be marked complete without the corresponding evidence.
