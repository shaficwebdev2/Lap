# Lap Phase 3 — Company Operational Dashboard

Date: 2026-12-15

## Implemented

- Replaced the plain overview tile list with a structured operational command centre.
- Added a clear live-workload summary and a derived attention total based only on the authorized missing-information, review and exception queue counts.
- Added KPI cards for attention, review, approval-ready, processing, received, intake receipts and exceptions.
- Added a shipment pipeline list with direct links to the corresponding operational views.
- Added quick-access actions for inbox, document review, missing information and exceptions.
- Added responsive layouts for desktop, tablet and narrow phones.
- Clearly described the counts as current snapshots rather than historical trends.

## Data integrity

- KPI values continue to come from the existing tenant-scoped review queue and intake inbox APIs.
- The dashboard does not fabricate trends, revenue, SLA performance, OCR accuracy, or historical comparisons.
- If a queue count is unavailable, its card displays an em dash; the aggregate attention figure also remains unavailable rather than silently treating unknown data as zero.
- All shortcuts route through the existing company view handler; no backend permission or workflow contract was changed.

## Verification

- `node scripts/check-source.mjs`: 228 JavaScript files checked, 0 syntax failures.
- `npm test`: 647 tests, 646 passed, 0 failed, 1 skipped.
- The skipped test requires an external Certificate of Origin benchmark PDF that is not present in this archive.
- No authenticated browser E2E or screenshot visual regression was run; visual behavior still needs a real signed-in browser pass.

## Safety boundary

No database, credentials, customer records, Supabase configuration, Render service, or GitHub repository was changed. No deployment was performed.

## Next phase

Phase 4 — Company Operations and Shipment Management: audit and improve the inbox, manual intake, shipment register, and shipment-detail journeys, including filtering, pagination, document history and cross-workspace links.
