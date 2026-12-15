# Phase 114 — Company Onboarding and Review Dashboard Completion

Date: 14 December 2026  
Baseline: Phase 113 source archive (`logistics-automation-phase113-native-dialog-repair.zip`)  
Scope: platform-admin company onboarding workspace and tenant-scoped company review dashboard.

## Objective

Turn the existing onboarding checklist and shipment review foundation into connected, evidence-led workflows. Preserve the Phase 113 server authorization model, tenant boundaries, existing migrations and V1 output boundary.

## Delivered in source

### Platform Admin — Company onboarding workspace
- Replaced the plain onboarding status list with a guided six-stage activation workspace:
  1. Company details
  2. Users and roles
  3. Document intake
  4. Output formats
  5. Sample validation
  6. Customer acceptance
- Added live completion percentage, per-stage status, stage descriptions and evidence-on-record display.
- Added task navigation into the existing company profile, membership overview and output-format workspaces.
- Added an inline progress editor with status, evidence, blocker explanation and mandatory audit reason fields.
- Completion and ordering remain controlled by the existing platform RPC and database prerequisites; the UI cannot force a stage complete.
- After creating a company and its first administrator, the admin app now opens that company’s onboarding workspace automatically.
- Replaced the broken platform-admin membership tab (which attempted to call a company-permission endpoint without tenant membership) with a read-only live account summary and clear handoff to the company administrator. Platform admins do not receive implicit tenant membership or employee-management bypasses.

### Company Review — Onboarding dashboard
- Added a tenant-scoped setup dashboard visible only to users with `company.settings.manage`.
- Loads the operational profile and six onboarding steps from the existing guarded company-configuration API.
- Shows completion count, progress bar, stage descriptions, recorded evidence and actionable links to existing company tools.
- Allows authorized company administrators to update stage status through the existing guarded onboarding endpoint. Completion/blocking requires evidence text; server/database prerequisites remain authoritative.
- Dashboard is refreshed when a company is selected, including the initial company selected after login.

### Shipment review workspace
- Added a live shipment summary strip for document count, extracted-field count, open conflicts, open blockers and current revision.
- Preserved the two-sided review layout: original source documents on one side and extracted fields/human decisions on the other.
- Added field-to-source navigation: a reviewer can jump from an extracted field to its linked original document card, which is briefly highlighted.
- Existing field corrections, human confirmation, not-applicable decisions, conflict resolution, blocker overrides, missing-information holds, approval and output generation continue to use the existing APIs and permissions.

### UI / accessibility
- Added responsive onboarding and review styles for desktop, tablet and narrow mobile screens.
- Kept existing focus, reduced-motion and semantic-control patterns.
- No customer documents, secrets, service-role keys or browser-side persistent auth tokens were introduced.

## Files changed

- `public/admin.js`
- `public/admin.css`
- `public/review.html`
- `public/review.js`
- `public/review.css`
- `test/onboarding-review-dashboard.test.mjs`
- This report

## Verification

- `npm run check`: PASS.
- `npm test`: 582 total, 581 passed, 0 failed, 1 skipped.
- The skipped test remains the external Certificate of Origin benchmark test; its customer benchmark PDF is not in this archive.
- Added four focused regression tests for the six-stage onboarding workspace, tenant-scoped onboarding dashboard, live shipment review summary/source navigation, and responsive styling.
- `node --check public/admin.js`: PASS.
- `node --check public/review.js`: PASS.

## Not claimed / remaining acceptance gates

1. No authenticated real-browser Playwright/Cypress session has been run. UI behavior must still be exercised in a browser on desktop and mobile.
2. No Git push or Render deployment has been performed. The Phase 113 report states the deployed Render service remains on Phase 102; this Phase 114 archive is source only until the user pushes and deploys it.
3. No new Supabase migration was required or applied for this UI-focused phase. The existing onboarding RPCs and RLS remain the enforcement layer.
4. Platform admin can see aggregate membership counts, not employee identities or passwords. Employee creation remains with the company administrator through the tenant-scoped Manage Staff workflow.
5. The document scanner/worker is still not deployed and document processing must remain fail-closed until its safety gates are verified.
6. Real Gmail/Microsoft 365/WhatsApp provider connections, customer documents, Uganda ASYCUDA XSD/accepted XML fixtures, tenant-isolation tests, load/failure tests and backup/restore drills remain external release gates.
7. The system still generates XML/CSV for download only. It does not submit to ASYCUDA automatically.

## Recommended next phase

### Phase 115 — Authenticated browser acceptance and end-to-end workflow proof
- Run Playwright against authenticated `/admin` and `/review` with real staging users and two isolated tenants.
- Exercise company creation, first-admin sign-in, profile save, staff creation, intake configuration, sample upload, output-profile preview/approval and onboarding progression.
- Exercise upload → scan/quarantine → processing → extraction evidence → human correction → conflict resolution → validation → approval → XML/CSV generation/download.
- Verify every visible button, modal, keyboard interaction, empty/loading/error state and mobile breakpoint.
- Confirm tenant A cannot view or mutate tenant B's documents, shipments, staff, outputs or onboarding state.
- Do not claim production readiness until the scanner, worker, provider accounts and external data dependencies are actually available and verified.
