# Lap — Phase 143 Company Application Shell Correction

Date: 15 December 2026  
Base: Phase 142 final-acceptance archive.  
Scope: correct the company workspace desktop navigation hierarchy while preserving the existing company workflow, permissions, API contracts and private platform-owner control plane.

## Why this correction was necessary

The Phase 141 report described the company navigation as polished, but direct inspection of the Phase 142 `public/review.css` showed that the company navigation remained a horizontally scrolling strip at desktop widths. The private `/admin` control plane already had a vertical sidebar, so the two workspaces did not meet the agreed app-shell standard consistently.

## Changes

- Converted the existing company navigation into a persistent vertical desktop rail at widths above 1100px.
- Added a compact workspace label, consistent active/current-page treatment, hover and focus-friendly control sizing, bounded vertical scrolling and a restrained surface/shadow treatment.
- Shifted the existing company toolbar and workspace content into the main content column without changing the HTML navigation IDs, data attributes, button labels or JavaScript event contracts.
- Kept tablet navigation horizontal and sticky; retained the existing narrow-phone navigation behavior and touch target rules.
- Added a short-viewport adjustment and reduced-motion handling.
- Added regression tests for the desktop rail, content offset, existing DOM contracts and tablet/mobile navigation behavior.

## Explicitly preserved

- All eleven company workspace destinations and their existing permission-filtered visibility.
- Shipment register, inbox, upload, review, missing-information, exceptions, outputs, reports, team, integrations and settings behavior.
- The separate private platform-owner control plane and its server authorization boundary.
- Tenant isolation, review approval gates, supervisor override/audit rules, secure employee creation and download-only XML policy.
- PWA service-worker privacy boundary; authenticated pages and customer documents remain uncached.

## Verification

- Targeted Phase 143 tests: **3 passed, 0 failed**.
- Full `npm test`: **681 total; 680 passed; 0 failed; 1 skipped**. The skipped Certificate of Origin benchmark still requires its external reference PDF dataset.
- `npm run check`: **237 JavaScript files syntax-checked; 0 failed**.
- CSS structural validation: balanced braces, no unterminated comments or strings in `public/review.css` and `public/admin.css`.
- Headless Chromium visual capture was attempted at desktop, tablet and phone widths but did not complete within the runtime limit. Therefore no screenshot or visual-browser acceptance is claimed.

Passing source tests and structural CSS checks do not establish real-browser appearance, authenticated E2E or release readiness.

## Remaining release gates

Phase 142's live gates remain open: authenticated browser journeys, two-tenant negative tests across API/database/Storage/outputs/jobs, live scanner and worker, real provider subscriptions, labelled Uganda document accuracy benchmark, customer-approved XML/CSV validation, database plus object-storage restore drill, migration-ledger reconciliation, reproducible dependency installation, container build and production release smoke tests.

## Status

**Phase 143 source correction implemented.** The change is limited to the company shell and regression coverage. No external service, database, GitHub repository or deployment was modified.
