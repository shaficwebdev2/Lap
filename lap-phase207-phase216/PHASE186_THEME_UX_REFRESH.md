# Phase 186 — Lap visual theme and UX refinement

## Base and compatibility
- Built on the Phase 185 repository-root dual-workspace repair.
- Preserved the repository-root Docker build configuration (`Dockerfile`, `render.yaml`, `package.json`).
- Preserved the separate `/admin` and `/review` PWA manifests, service workers, scopes and cache namespaces.
- No Supabase migration or database schema change was added.

## Visual and interaction updates
- Introduced a unified midnight-slate and jade visual identity across Platform Admin and Company Workspace.
- Refined backgrounds, navigation states, panels, tables, buttons, form focus states, queue selection and status surfaces.
- Added restrained page-entry, card and hover transitions to make navigation feel more responsive without distracting from shipment operations.
- Preserved responsive layouts, visible keyboard focus and reduced-motion support.
- Kept the two workspaces visually related while retaining their separate app identities and navigation.

## Additional routing repair found during verification
- Added the missing main-server dispatch for `/api/v1/platform/tenants/:tenantId/validation-profiles` and `/api/v1/platform/tenants/:tenantId/extraction-calibration`.
- Reused the existing platform validation API, which enforces authenticated platform-admin access.
- The required Phase 158 database functions already exist in the migration set; no new migration was created.

## Verification
- `npm run check`: 271 JavaScript files syntax-checked; 0 failures.
- `npm test`: 737 tests; 736 passed, 0 failed, 1 skipped.
- The skipped test requires an external Certificate of Origin benchmark PDF.
- Full tests are local automated checks only; no live authenticated browser acceptance, tenant-isolation exercise, real provider test, or production deployment was performed.

## Deployment notes
- Render service remains configured for repository root, `./Dockerfile`, branch `main`.
- Render automatic deployment is disabled; a deployment must be manually triggered after the code is pushed.
- Do not apply or reset Supabase migrations as part of this visual update.
