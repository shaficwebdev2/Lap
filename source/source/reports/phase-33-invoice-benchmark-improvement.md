# Phase 33 — invoice paragraph extraction and benchmark correction

## Code changes
- Paragraph item extraction now joins a wrapped amount on the next line when the previous line ends in `EUR`, `= EUR`, `=`, or `we invoice`.
- This prevents missing paragraph rows from shifting the descriptions and amounts of subsequent items.
- The invoice extractor recognizes the explicit phrase `Statutory VAT at mixed rates is applied` as VAT excluded, with the exact source line retained as evidence.
- Reverse-charge invoices remain `unspecified` for included/excluded treatment; the extractor does not invent a VAT charge.

## Source-aware benchmark semantics
- VAT-inclusive line prices are printed gross, while the synthetic ground-truth labels store net values. The benchmark computes expected printed gross values from the labelled per-line VAT rate using integer-cent rounding.
- When the source uses `For ... we invoice [amount]` and does not print quantity or unit price, the extractor retains nulls. The benchmark does not penalize those missing values as errors or invent quantity 1.
- The benchmark reports only fields explicitly printed or semantically comparable to the source.

## Results — 200 synthetic digital-PDF invoices
| Measure | Exact |
|---|---:|
| Invoice number, vendor, recipient, dates, total, currency | 200/200 each |
| Subtotal excluding VAT-inclusive subtotal cases | 152/152 |
| Printed VAT amount | 147/147 |
| Exact line-item count | 200/200 documents |
| Line-item descriptions | 889/889 |
| Printed line-item amounts | 889/889 |
| Explicit quantities | 764/764 |
| Explicit unit prices | 764/764 |
| Evaluated VAT treatment | 453/453 |
| Complete documents under source-aware semantics | 200/200 |

Arithmetic checks: 89 pass, 79 warnings, 32 not evaluated. Warnings align with labelled subtotal/total inconsistency cases.

## Limitations
- Poppler extracted digital PDF text; Google Document AI/PaddleOCR was not called. This does not measure OCR accuracy.
- The dataset is synthetic European B2B invoice data, not Uganda customs manifests or actual customer documents.
- All extraction fields remain uncalibrated and review-required. These results do not establish a 99% production accuracy guarantee.
