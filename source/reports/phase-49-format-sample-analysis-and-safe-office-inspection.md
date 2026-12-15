# Phase 49 — deeper format-sample analysis and safe Office inspection

Status: source implementation and automated unit tests added. No Supabase migration was required because Phase 48 already stores versioned JSON analysis results. No live database migration, bucket creation, deployment, or provider call was performed.

## Delivered

- Added a bounded ZIP central-directory reader for DOCX/XLSX samples. It rejects path traversal, duplicate paths, symlinks, encryption, unsupported compression, ZIP64 archives, CRC/size mismatches, invalid local-header metadata, excessive entry counts, oversized entries, excessive total expansion and extreme compression ratios.
- Validates Office XML parts as well-formed XML without DTD/entity processing. Rejects external relationships, macro projects, OLE embeddings, external-link parts, ActiveX and custom UI content.
- DOCX: extracts paragraph text metadata from `word/document.xml`; does not expose document text or sample cell values in the saved analysis result. Header/footer, comments, OCR and embedded media content are not extracted.
- XLSX: enumerates sheets, reads first-row labels and basic non-formula cell types, counts formula cells but never treats cached formula results as source values. A multi-sheet workbook is held for human sheet selection; no mapping suggestions are produced for it.
- PDF: runs bounded Poppler text extraction for digital PDFs. Scanned/no-text PDFs are routed to OCR/manual review; the format-onboarding analyzer does not invoke a paid OCR service.
- CSV: supports comma, semicolon and tab delimiters, quoted values, escaped quotes, CRLF, duplicate header detection, inconsistent row counts and bounded type summaries. It does not persist cell contents.
- XML: reports nested element paths, rejects DTD/entities and malformed nesting, and preserves namespace-qualified source paths for mapping review.
- Mapping proposals support exact-label CSV/XLSX columns and XML element paths. Ambiguous duplicate target mappings are held as conflicts. Proposals remain draft-only; no mapping is automatically saved, approved or published.
- Platform onboarding UI now renders the stored sample list after collection selection, displays structural summaries and mapping suggestions, and allows the operator to rerun analysis with an audit reason.
- A missing external certificate-of-origin benchmark fixture now produces an explicit skipped test unless `LOGISTICS_TEST_DATASET_DIR` is set; the test is not counted as a pass.

## Security boundaries and limitations

- Office files remain `quarantined` after structural parsing. The parser is not an antivirus scanner and does not certify a file as malware-free. A separate malware-scanning service and operational quarantine-release process are still required before any customer-supplied Office document is trusted for general processing.
- This is not a full OOXML implementation. Unsupported workbook features, complex shared-string formats, external data connections, formulas, macros, embedded objects and multi-sheet auto-selection are not executed or interpreted. Complex or ambiguous files must go to human review.
- Scanned PDFs/images still require a configured, benchmarked OCR provider. No paid OCR call was made.
- `xls` binary workbooks remain unsupported.
- Structural inspection is not field correctness. Mapping proposals are exact alias suggestions, not truth claims; human approval and a separate versioned output profile workflow remain mandatory.
- No Uganda ASYCUDA XML contract is inferred. A real accepted Uganda sample, exact matching XSD bundle, field dictionary and code lists remain required.

## Verification

- New targeted tests cover DOCX text extraction, XLSX sheet/column analysis, formula-cell handling, multi-sheet hold, malformed XML, path traversal, external relationships, embedded active content, CSV delimiter detection and nested XML paths.
- Full suite at final verification: 320 passed, 0 failed, 1 skipped (external benchmark file absent).
- `npm run check`: passed.
- `npm install --package-lock-only` could not reach the npm registry (`EAI_AGAIN`); no incomplete lockfile was generated.

## Rollout

This phase changes application source only. It does not authorize applying Phase 41, 47 or 48 migrations. The live-schema reconciliation report states that `format-samples` and the Phase 41 tables were absent at that snapshot. Before using these APIs against the development project, reconcile and review Phases 35–37 and 41–48, verify the exact live migration history and take a backup. Do not run `supabase db reset`.
