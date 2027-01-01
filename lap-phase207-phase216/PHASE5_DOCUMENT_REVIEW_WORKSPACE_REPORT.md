# Lap Phase 5 — Document Review Workspace

Date: 2026-12-15

## Implemented

- Refined field cards to present the extracted value, field state, a concise confidence label and a human-review-required indicator.
- Kept OCR confidence and calibrated extraction confidence explicitly distinct; raw technical diagnostics are no longer the primary client-facing presentation.
- Moved raw OCR/extraction confidence values, risk classification, calibration version and reason codes into a collapsed technical-details disclosure, shown only to users with `review.correct` permission.
- Preserved source excerpts and page evidence directly with the extracted field.
- Improved correction controls by grouping them into a visually distinct staff correction area.
- Improved source-document navigation: selecting a field's source reference scrolls to and highlights the original document; when the original is a PDF and a source page is known, the PDF preview is directed to that page.
- Preserved side-by-side document/data review on wide screens and stacked review on narrow screens.

## Important interpretation

- A high/medium/low label reflects the system's stored confidence status; it is not a guarantee that the extracted value is correct.
- Uncalibrated values are labelled “Not calibrated”; the UI does not convert OCR page confidence into correctness confidence.
- The UI does not claim the document itself is authentic or that the extracted data is correct. Human review and validation remain required by the workflow.

## Verification

- `node scripts/check-source.mjs`: 230 JavaScript files checked, 0 syntax failures.
- `npm test`: 654 tests, 653 passed, 0 failed, 1 skipped.
- The skipped test requires an external Certificate of Origin benchmark PDF that is not present in this archive.
- No authenticated browser E2E or PDF-viewer cross-browser verification was run; source-level tests confirm the intended page-fragment navigation behavior only.

## Safety boundary

No database, API, tenant permissions, storage objects, credentials, Supabase project, Render service or GitHub repository was changed. No deployment was performed.

## Next phase

Phase 6 — Company Administration: review direct employee account creation, team visibility, account lifecycle and company settings from the company administrator's perspective.
