# Phase 3 extraction benchmark report

## Scope and method

This report records local deterministic-parser checks against the supplied clean test dataset. The test ZIP was inspected before extraction: 781 entries, 59,323,707 bytes uncompressed, no absolute or parent-traversal paths, and no suspicious compression-ratio entries. The dataset was extracted into a temporary local test directory and is not bundled in this codebase ZIP.

All PDF text was extracted locally with Poppler. These checks do not call Google Document AI, do not upload documents to Supabase, and do not establish production OCR accuracy. The invoice benchmark is synthetic European B2B data, not Uganda-specific customs data.

## Bill of Lading smoke set

Three supplied digital PDFs were checked: one Master-labelled B/L and two House/generic B/L layouts. The dataset script asserts 13–16 selected fields per document, source evidence for every present field, and that all machine fields remain uncalibrated and review-required.

| Document | Selected fields checked | Present fields | Evidence records | Result |
|---|---:|---:|---:|---|
| MBL_cargolint_bl_01_ocean.pdf | 16 | 15 | 16 | PASS |
| HBL_cargolint_bl_02_house.pdf | 15 | 15 | 16 | PASS |
| HBL_tradeguard_sample_bill_of_lading.pdf | 13 | 12 | 13 | PASS |

Important conservative outcomes:
- A generic title such as “BILL OF LADING” or “OCEAN BILL OF LADING” does not cause the system to invent Master/House type.
- “To Order of Shipper” is retained as the consignee value.
- Container IDs are extracted from the container column or explicit container line; seal IDs are not promoted to container IDs.
- Package count/type, goods description, gross weight and measurement are read from column positions where available.
- Unseen values remain missing; the test does not infer net weight, place of receipt, or voyage number when absent.

This is a three-document layout regression set, not a statistical accuracy estimate.

## Commercial invoice benchmark

The supplied InvoiceBenchmark set contains 200 synthetic PDFs and corresponding JSON ground truth. All 200 PDFs were classified as `commercial_invoice`, and all 200 passed the conservative English-language heuristic.

| Field/check | Exact result |
|---|---:|
| Invoice number | 200 / 200 |
| Vendor | 200 / 200 |
| Recipient | 200 / 200 |
| Invoice date | 200 / 200 |
| Due date | 200 / 200 |
| Currency | 200 / 200 |
| Printed total | 200 / 200 |
| Net subtotal, where comparable (VAT-excluded/unspecified layouts) | 152 / 152 |
| Printed VAT amount, where present | 147 / 147 |

### Ground-truth caveat

Forty-eight invoices use VAT-inclusive subtotal wording. In those PDFs, the printed subtotal is the VAT-inclusive amount, while the benchmark's `rendered_subtotal` value is the underlying net subtotal. The parser preserves the printed amount and records `subtotal_vat_treatment = included`; it does not rewrite the source value to match the net ground-truth field. These 48 cases are therefore excluded from the net-subtotal exact-match denominator. The benchmark's `rendered_subtotal` label is not the literal displayed subtotal for those cases.

In 48 VAT-inclusive cases and 5 reverse-charge cases, the PDF does not print a separate VAT amount. The extractor leaves `vat_amount` missing rather than calculating or inventing a displayed amount. Reverse-charge wording does not create a fabricated `0.00` value.

### Arithmetic checks

The invoice benchmark injects 40 total errors and 40 subtotal errors.

| Ground-truth consistency | Pass | Warning | Not evaluated |
|---|---:|---:|---:|
| Correct (120) | 86 | 0 | 34 |
| Total error (40) | 0 | 40 | 0 |
| Subtotal error (40) | 0 | 39 | 1 |

The parser therefore flagged 79 of the 80 deliberately injected errors. One subtotal-error case was not evaluable because the document did not expose enough printed tax information to perform a safe check. Thirty-four correct cases were also left unevaluated where VAT inclusion/discount semantics could not be established safely. The system does not guess a VAT treatment merely to force a pass/fail result.

## Packing list benchmark

Two supplied digital PDFs were checked using both Poppler's reading-order text and layout-preserving text. The deterministic parser extracts labelled document/party/reference/summary fields and package rows. Package-row net/gross sums are compared with the printed document totals; a mismatch creates a validation warning and does not change either source value.

| Document | Packing number | Package rows | Row net sum vs printed | Row gross sum vs printed | Result |
|---|---|---:|---:|---:|---|
| packing_list_cargolint_001.pdf | PL-2026-00451 | 4 | 179.0 vs 179.0 KG | 198.0 vs 198.0 KG | PASS |
| packing_list_detailed_cargolint_002.pdf | PN-2026-0093 | 4 | 188.0 vs 188.0 KG | 219.0 vs 219.0 KG | PASS |

The second document is labelled “PACKING SLIP” and uses a different package-number layout; classification now recognizes packing lists, slips and notes. The first document includes a wrapped table row where the quantity appears on the next line, which the layout-aware parser joins to the correct carton range. These two documents are a layout regression check only, not a statistical accuracy estimate. Both still require human review; no extraction confidence is calibrated.


## Cargo manifest benchmark

The supplied `SISPI_outward_foreign_cargo_manifest_39p.pdf` is a 39-page digital PDF. Layout-preserving text extraction identified 80 bill-of-lading entries across all pages. The header parser extracted vessel `TSS GLORY`, voyage `VTG12110E`, loading port `SA-JEDDAH`, discharge port `YE-ADEN`, and sailing date `2021-12-18`. Across the 80 detected entries, all B/L numbers, package counts and gross weights were present; 127 container associations were detected, with no duplicate B/L numbers in this file. Five consignee fields, ten notify-party fields and three container lists are absent in the source/layout and remain missing. All 80 records are still review-required. The completeness status is not an accuracy score and no manifest grand-total reconciliation is claimed.

The separate scanned Port of Aden manifest is 23 pages. A bounded PDF splitter was added and smoke-tested: it produces two online OCR request files covering pages 1–15 and 16–23. OCR was **not** executed because live Google Document AI credentials/cost approval are not configured. The worker deliberately does not run the fixed-column manifest extractor on OCR reading-order text; scanned manifests remain in human review until OCR geometry/table segmentation is benchmarked. This prevents column drift from silently assigning container IDs or parties to the wrong bill.


## Delivery-order layout smoke test

The supplied `delivery_order_template_dripcapital.pdf` is a blank, single-page form, not a completed delivery order. A versioned `delivery-order-v1.0.0` extractor was added for labelled D/O number/date, B/L number, carrier/agent, terminal/warehouse, vessel/voyage, consignee, release-to party, marks, package count, goods description, gross weight, discharge port, delivery place, free-time/validity, signature date and container-shaped references. The parser accepts explicit label/value pairs and refuses to turn the template's instructional prose or placeholder headings into field values. The dataset smoke test classified the file as `delivery_order`, emitted 17 expected field slots, 0 populated values and 0 evidence records. Three controlled unit tests cover labelled-value extraction, blank-template non-fabrication, and container identifier caution. This is a classification/layout and parser-regression check only; no completed delivery-order ground truth was supplied, so no field accuracy percentage is claimed. All fields remain uncalibrated and human-review-required.

## Safety properties verified in this phase

- Invoice monetary strings are normalized without JavaScript floating-point arithmetic; arithmetic uses integer cents (`BigInt`).
- English, German and Swiss thousands/decimal separators are handled in the benchmark.
- Negative credit-note amounts are retained with their signs.
- Multiple VAT rates are retained in `vat_breakdown`; `vat_amount` stores the sum of explicitly printed VAT components.
- Conditional payment terms such as `2/10 net 30` are not silently applied as discounts.
- VAT-inclusive subtotals are distinguished from VAT-exclusive subtotals.
- Arithmetic mismatches are flagged; displayed source values are never silently corrected.
- All extracted fields remain `uncalibrated` and `review_required = true`; OCR page confidence remains separate from correctness.
- OCR-derived evidence can retain normalized page bounding boxes when supplied by the OCR provider.

### Invoice line items

The parser extracts line-item descriptions, quantity, unit price and amount from columnar tables and explicit paragraph statements. It never assumes a quantity of one when the document only prints an amount; quantity and unit price remain `null` in that case. Each line item carries the source-stated VAT treatment (`included`, `excluded`, or `unspecified`) and a separate arithmetic check.

Across the 133 table/mixed-layout invoices, all item counts matched the labelled count. For the 103 VAT-exclusive/neutral table/mixed invoices, all **454 line-item rows** matched the labelled description, quantity, unit price and amount exactly. The other 30 table/mixed invoices (146 rows) explicitly include VAT in their printed line-item prices; those gross values are preserved and marked `vat_treatment = included`, rather than silently converted to the benchmark's net values.

### Phase 33 update — paragraph wrapping and benchmark semantics

The paragraph parser now joins amounts wrapped after a currency marker, after `=`, and after `we invoice`, preventing following rows from shifting out of alignment. The benchmark now compares VAT-inclusive printed line prices to the expected gross values derived from labelled net values and per-item VAT rates, using integer-cent rounding. It also treats quantity/unit price as not printed (and therefore correctly `null`) when the source says `For ... we invoice [amount]` without a quantity. Reverse-charge documents are not forced into included/excluded VAT treatment.

Updated results across all 200 synthetic digital-PDF invoices: exact item counts 200/200; descriptions 889/889; printed amounts 889/889; explicit quantities 764/764; explicit unit prices 764/764; evaluated VAT treatment 453/453; complete documents under these source-aware semantics 200/200. Arithmetic checks: 89 pass, 79 warnings, 32 not evaluated. The warnings match labelled total/subtotal inconsistencies. These results do not measure OCR, scanned documents, actual customer manifests or Uganda customs accuracy. All extracted fields remain uncalibrated and require human review; no 99% production claim is made.

## Remaining work before production use

- Add OCR table-cell extraction for scanned invoice tables; test the improved paragraph parser against real customer invoices and additional document templates.
- Build customs-declaration and certificate-of-origin extractors; obtain completed delivery-order examples with labelled ground truth; expand B/L and packing-list testing beyond the current small sample sets.
- Validate extraction against the supplied remaining test documents, including scans and multi-page manifests, and add edge-case/failure-injection coverage.
- Configure and live-test the chosen OCR provider only after credentials and costs are explicitly approved; the Google Document AI adapter has not yet made a live call.
- Calibrate field confidence against a labelled benchmark; until then all extraction confidence scores remain NULL.
- Build the human review interface, shipment matching, validation rules, audit UI, and XML/CSV generation. ASYCUDA output must remain download-only in V1.

## Certificate-of-origin extraction stage

The supplied `certificate_of_origin_cargolint.pdf` is one digital, one-page certificate sample. A versioned `certificate-of-origin-v1.0.0` extractor was added to the worker. It captures certificate number/date, exporter and consignee blocks, origin/destination countries, transport details, invoice and letter-of-credit references, vessel/voyage, certifying authority, the origin attestation text, and the goods table with marks, descriptions, quantities and HS codes when the source text is unambiguous.

The dataset check confirmed the certificate number, parties, countries, invoice reference, vessel/voyage and four goods rows. One goods quantity is concatenated with the product dimension in the PDF text layer (`M10x505,000 PCS`); the parser deliberately leaves that quantity null and marks that row partial instead of guessing `5,000` or another value. The issuer's authenticity and the truth of the origin claim are not verified by text extraction. All fields remain uncalibrated and require human review. This is one-document parser regression coverage, not a statistical accuracy estimate.
