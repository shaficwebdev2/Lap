# Phases 8–17 verification checkpoint

Date: 2026-12-09

## Automated code checks
- `npm test`: 173 passed, 0 failed.
- Integration credential admin API tests verify permission gating and that encrypted credentials are never returned.
- `npm run check`: passed (Node syntax checks for server, worker, APIs, processing modules, generators and tests).
- Dataset verification scripts passed for B/L, invoice, packing list, cargo manifest, delivery-order template and Certificate of Origin.

## Supplied dataset measurements
- Bills of Lading: 3 supplied PDFs passed the current deterministic extraction checks.
- Commercial invoices: 200 synthetic PDFs. Invoice number, vendor, recipient, invoice date, due date, total and currency were exact in 200/200. Comparable subtotal was exact in 152/152 and printed VAT amount exact in 147/147.
- Invoice line items are not production-grade: 111/200 documents were fully complete; 187/200 had exact item counts; amounts exact in 627/872 checked; unit prices exact in 546/754 checked. Several tax-included/excluded layouts remain unresolved. Human review is mandatory.
- Packing lists: 2 supplied PDFs; row totals and arithmetic reconciliation passed the current tests.
- Digital cargo manifest: 39 pages, 80 B/L entries, 0 duplicate B/L numbers in this sample. Missing consignee/notify/container details remain flagged for review.
- Scanned cargo manifest: 23 pages safely split into 15-page and 8-page chunks. OCR was not executed.
- Delivery order: supplied file is a blank template; no completed-document accuracy benchmark exists.
- Certificate of Origin: supplied sample extracted conservatively; ambiguous quantity remains blank and review-required.

## Live Supabase checkpoint
- Existing project: `luwkgniqmyqrktjubdwi` (development project).
- 55 migrations recorded and local filenames aligned with the recorded version/name history.
- The first 10 historical migration files in this repository are empty placeholders because their original SQL bodies were unavailable. This repository cannot clean-install a new Supabase project until those bodies are restored or a reviewed baseline export is generated.
- Tables/buckets for validation profiles, reconciliation proposals, output profiles, XSDs and outputs are present.
- No tenant, shipment, document, validation profile, output profile, reconciliation proposal or generated output records were created during these build phases.
- `shipment-documents`, `shipment-outputs` and `shipment-schemas` are private.
- Security advisor reports only the two intentionally service-role-only integration credential/sync tables as RLS-enabled without authenticated policies.
- Performance advisor reports no unindexed foreign keys after supporting indexes were added. It reports 51 unused indexes because this development database has no tenant/shipment workload; do not remove them until real workload analysis is available.

## Deployment verification not completed
- A local API startup smoke test could not start because `@supabase/supabase-js` was not installed in the workspace. The package registry timed out during lockfile/install attempts. The Dockerfile installs the dependency during image build, but that image build was not run here.
- No real browser end-to-end run, Render deployment, worker process deployment, OAuth consent, Gmail/Graph subscription, Meta webhook delivery, OCR API call or outbound notification delivery was performed.
- No claim of 99% accuracy or production reliability is made.
