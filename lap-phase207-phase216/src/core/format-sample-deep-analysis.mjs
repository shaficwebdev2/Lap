import { extractPdfPages } from '../document-processing/pdf-text.mjs';
import { inspectOfficeArchive } from './safe-office-archive.mjs';
import { analyseFormatSample } from './format-sample-analysis.mjs';

function fail(code) { const error = new Error(code); error.code = code; throw error; }
function safeText(text, format) {
  if (!text || !text.trim()) return { status: 'manual_review_required', format, reason: 'No selectable text was found. A human must review the original or an approved OCR provider must process it.', ocr_required: true };
  return analyseFormatSample({ bytes: Buffer.from(text, 'utf8'), format: 'text', scanStatus: 'clean' });
}

/** Bounded, read-only analysis. It never changes the quarantine state or approves a mapping. */
export async function analyseFormatSampleDeep({ bytes, format, scanStatus = 'clean' }) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) fail('FORMAT_SAMPLE_EMPTY');
  if (format === 'csv' || format === 'xml' || format === 'xsd' || format === 'text') return analyseFormatSample({ bytes, format, scanStatus });
  if (format === 'xlsx' || format === 'docx') {
    if (scanStatus === 'rejected') fail('FORMAT_SAMPLE_NOT_CLEARED_FOR_ANALYSIS');
    const result = inspectOfficeArchive(bytes, format);
    if (format === 'xlsx') {
      const sheets = result.sheets ?? []; const first = sheets[0];
      return { status: first?.columns?.length && sheets.length === 1 ? 'analysis_ready' : 'manual_review_required', format, parser_version: '1.1.0', analysis_scope: 'office_structure_only_not_field_mapping', scan_status_at_analysis: scanStatus, security_disposition: 'structurally_inspected_but_still_quarantined_no_antivirus_scan', ...result,
        kind: 'xlsx', columns: first?.columns ?? [], row_count: first?.row_count ?? 0, sheet_selection_required: sheets.length > 1, ...(sheets.length > 1 ? { reason: 'Workbook has multiple sheets. Mapping suggestions are withheld until a human selects the intended sheet.' } : {}) };
    }
    return { status: result.text_available ? 'analysis_ready' : 'manual_review_required', format, parser_version: '1.1.0', analysis_scope: 'office_text_only_not_field_mapping', scan_status_at_analysis: scanStatus, security_disposition: 'structurally_inspected_but_still_quarantined_no_antivirus_scan', ...result, kind: 'text' };
  }
  if (format === 'pdf') {
    if (scanStatus === 'rejected' || scanStatus === 'quarantined') fail('FORMAT_SAMPLE_NOT_CLEARED_FOR_ANALYSIS');
    let pages;
    try { pages = await extractPdfPages(bytes, { timeoutMs: 20_000, maxOutputBytes: 8 * 1024 * 1024, layout: true }); }
    catch (error) {
      if (['PDF_TEXT_EXTRACTOR_UNAVAILABLE','PDF_TEXT_EXTRACTION_TIMEOUT','PDF_TEXT_OUTPUT_LIMIT_EXCEEDED','PDF_TEXT_EXTRACTION_FAILED'].includes(error.message)) return { status: 'manual_review_required', format, parser_version: '1.1.0', reason: error.message, ocr_required: true };
      throw error;
    }
    if (!pages.pages.length || !pages.text.trim()) return { status: 'manual_review_required', format, parser_version: '1.1.0', reason: 'PDF has no selectable text; scanned-page OCR is required.', ocr_required: true, page_count: 0 };
    const textResult = safeText(pages.text, 'pdf');
    return { ...textResult, status: 'analysis_ready', format, parser_version: '1.1.0', analysis_scope: 'digital_pdf_text_only_not_field_mapping', scan_status_at_analysis: scanStatus, page_count: pages.pages.length, character_count: pages.text.length, non_empty_page_count: pages.pages.length, page_text_lengths: pages.pages.map(p => p.text.length), text_preview: undefined, ocr_required: false, kind: 'text' };
  }
  if (format === 'image') return { status: 'manual_review_required', format, parser_version: '1.1.0', reason: 'Image analysis requires a configured OCR provider and a benchmarked document pipeline.', ocr_required: true };
  return { status: 'manual_review_required', format, parser_version: '1.1.0', reason: 'No safe structural parser is available for this format.' };
}
