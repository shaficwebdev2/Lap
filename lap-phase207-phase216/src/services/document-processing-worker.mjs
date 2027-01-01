import { createHash } from 'node:crypto';
import { assessLanguage, classifyDocument } from '../document-processing/classifier.mjs';
import { extractBillOfLadingFields } from '../document-processing/bill-of-lading-extractor.mjs';
import { extractCommercialInvoiceFields } from '../document-processing/commercial-invoice-extractor.mjs';
import { extractPackingListFields } from '../document-processing/packing-list-extractor.mjs';
import { extractCargoManifestFields } from '../document-processing/cargo-manifest-extractor.mjs';
import { extractDeliveryOrderFields } from '../document-processing/delivery-order-extractor.mjs';
import { extractCertificateOfOriginFields } from '../document-processing/certificate-of-origin-extractor.mjs';
import { extractPdfPages, extractPlainText, getPdfPageCount } from '../document-processing/pdf-text.mjs';
import { recognizePdfInOnlineChunks } from '../document-processing/pdf-chunking.mjs';
import { claimDocumentProcessingJobs, readProcessingInput, downloadAndVerifyOriginal, startProcessingRun, finishProcessingRun, failDocumentProcessingJob, persistExtractedFields } from '../infra/document-processing-repository.mjs';
import { failJob, startJobLeaseHeartbeat } from '../infra/job-lease.mjs';
import { classifyJobFailure } from '../core/retry-policy.mjs';

const NEEDS_REVIEW_CODES = new Set([
  'SCANNED_PDF_REQUIRES_OCR', 'IMAGE_REQUIRES_OCR', 'OCR_PROVIDER_NOT_CONFIGURED',
  'INSUFFICIENT_TEXT_FOR_CLASSIFICATION', 'NON_ENGLISH_OR_MIXED_DOCUMENT',
  'DOCUMENT_LANGUAGE_UNCONFIRMED', 'DOCUMENT_TYPE_UNCONFIRMED',
  'GOOGLE_DOCUMENT_AI_FILE_SIZE_LIMIT_EXCEEDED', 'GOOGLE_DOCUMENT_AI_PAGE_LIMIT_EXCEEDED', 'GOOGLE_DOCUMENT_AI_TOTAL_PAGE_LIMIT_EXCEEDED',
  'CARGO_MANIFEST_OCR_LAYOUT_REQUIRES_REVIEW',
  'HUMAN_REVIEW_REQUIRED', 'FIELD_EXTRACTION_NOT_AVAILABLE_FOR_DOCUMENT_TYPE',
]);

export async function extractDocumentText({ bytes, mediaType, tenantId, documentId, ocrProvider }) {
  if (mediaType === 'application/pdf') {
    const [extracted, layoutExtracted, pageCount] = await Promise.all([extractPdfPages(bytes), extractPdfPages(bytes, { layout: true }), getPdfPageCount(bytes)]);
    if (extracted.text.length >= 40) return { ...extracted, layoutPages: layoutExtracted.pages, pageCount, engine: 'poppler_pdftotext', engineVersion: 'system', needsReviewCode: null };
    if (!ocrProvider) return { text: '', pages: [], pageCount, engine: null, engineVersion: null, needsReviewCode: 'SCANNED_PDF_REQUIRES_OCR' };
    if (ocrProvider.name === 'google_document_ai' && bytes.length > 40 * 1024 * 1024) return { text: '', pages: [], pageCount, engine: null, engineVersion: null, needsReviewCode: 'GOOGLE_DOCUMENT_AI_FILE_SIZE_LIMIT_EXCEEDED' };
    if (ocrProvider.name === 'google_document_ai' && pageCount > 500) return { text: '', pages: [], pageCount, engine: null, engineVersion: null, needsReviewCode: 'GOOGLE_DOCUMENT_AI_TOTAL_PAGE_LIMIT_EXCEEDED' };
    const result = ocrProvider.name === 'google_document_ai'
      ? await recognizePdfInOnlineChunks({ bytes, pageCount, provider: ocrProvider })
      : await ocrProvider.recognizeDocument({ bytes, mediaType, tenantId, documentId });
    return { text: result.text, pages: result.pages, layoutPages: [], pageCount: result.pages.length, engine: result.engine, engineVersion: result.engineVersion, needsReviewCode: null };
  }
  if (mediaType === 'text/csv' || mediaType === 'application/xml' || mediaType === 'text/xml') {
    const text = extractPlainText(bytes, mediaType);
    return { text, pages: [{ pageNumber: 1, text, confidence: null }], pageCount: 1, engine: 'native_utf8', engineVersion: '1', needsReviewCode: null };
  }
  if (mediaType.startsWith('image/')) {
    if (!ocrProvider) return { text: '', engine: null, engineVersion: null, needsReviewCode: 'IMAGE_REQUIRES_OCR' };
    const result = await ocrProvider.recognizeDocument({ bytes, mediaType, tenantId, documentId });
    return { text: result.text, pages: result.pages, layoutPages: [], pageCount: result.pages.length, engine: result.engine, engineVersion: result.engineVersion, needsReviewCode: null };
  }
  return { text: '', pages: [], engine: null, engineVersion: null, needsReviewCode: 'UNSUPPORTED_DOCUMENT_MEDIA_TYPE' };
}

async function failProcessingAttempt(client, { job, workerId, run, errorCode }) {
  const retryDelaySeconds = Math.min(900, 30 * (2 ** Math.max(0, Math.min(job.attempts - 1, 5))));
  return failDocumentProcessingJob(client, { run, jobId: job.id, workerId, errorCode, retryDelaySeconds });
}

export async function processDocumentProcessingJob({ adminClient, job, workerId, ocrProvider = null, requireSecurityScan = false, persistProvenance = false }) {
  if (!job?.id || job.status !== 'leased' || job.lease_owner !== workerId || job.entity_type !== 'document_processing_run' || job.stage !== 'document_processing') {
    throw new Error('DOCUMENT_PROCESSING_LEASE_NOT_OWNED');
  }
  let runForRecovery = null;
  const attemptStartedAt = new Date().toISOString();
  let attemptOutcome = 'retryable_failure';
  let attemptErrorCode = null;
  const lease = startJobLeaseHeartbeat(adminClient, { jobId: job.id, workerId, extendSeconds: 120, intervalMs: 30_000 });
  try {
    const input = await readProcessingInput(adminClient, job);
    runForRecovery = input.run;
    await lease.pulse();
    await startProcessingRun(adminClient, input.run);
    const { bytes } = await downloadAndVerifyOriginal(adminClient, input.version);
    lease.assertOwned();
    if (requireSecurityScan) {
      const { data: scan, error: scanError } = await adminClient.from('document_security_scans')
        .select('id,scan_status,sha256_hex,released_at').eq('tenant_id',job.tenant_id).eq('document_id',input.document.id)
        .eq('document_version_id',input.version.id).order('created_at',{ascending:false}).limit(1).maybeSingle();
      if (scanError) throw new Error('DOCUMENT_SECURITY_SCAN_LOOKUP_FAILED');
      if (!scan || scan.scan_status !== 'clean' || !scan.released_at || scan.sha256_hex !== input.version.sha256_hex) throw new Error('DOCUMENT_SCAN_NOT_RELEASED');
    }
    const extracted = await extractDocumentText({
      bytes, mediaType: input.version.detected_media_type,
      tenantId: job.tenant_id, documentId: input.document.id, ocrProvider,
    });
    lease.assertOwned();
    const rawTextSha256 = extracted.text ? createHash('sha256').update(extracted.text, 'utf8').digest('hex') : null;
    let classification = { type: 'unknown', confidence: null, calibrated: false, reasons: [] };
    let status = 'needs_review';
    let errorCode = extracted.needsReviewCode;

    let fieldExtraction = null;
    if (!errorCode) {
      const language = assessLanguage(extracted.text);
      if (language.status === 'non_english_or_mixed') errorCode = 'NON_ENGLISH_OR_MIXED_DOCUMENT';
      else if (language.status !== 'probable_english') errorCode = 'DOCUMENT_LANGUAGE_UNCONFIRMED';
      else {
        classification = classifyDocument(extracted.text);
        if (classification.type === 'unknown') errorCode = 'DOCUMENT_TYPE_UNCONFIRMED';
        else {
          status = 'succeeded';
          const sourcePages = extracted.pages?.length ? extracted.pages : [{ pageNumber: 1, text: extracted.text, confidence: null }];
          if (classification.type === 'bill_of_lading') {
            fieldExtraction = extractBillOfLadingFields({ pages: sourcePages, layoutPages: extracted.layoutPages ?? [], ocrEngine: extracted.engine });
            status = 'needs_review';
            errorCode = 'HUMAN_REVIEW_REQUIRED';
          } else if (classification.type === 'commercial_invoice') {
            fieldExtraction = extractCommercialInvoiceFields({ pages: sourcePages, layoutPages: extracted.layoutPages ?? [], ocrEngine: extracted.engine });
            status = 'needs_review';
            errorCode = 'HUMAN_REVIEW_REQUIRED';
          } else if (classification.type === 'packing_list') {
            fieldExtraction = extractPackingListFields({ pages: sourcePages, layoutPages: extracted.layoutPages ?? [], ocrEngine: extracted.engine });
            status = 'needs_review';
            errorCode = 'HUMAN_REVIEW_REQUIRED';
          } else if (classification.type === 'cargo_manifest') {
            if (extracted.engine !== 'poppler_pdftotext' || !extracted.layoutPages?.length) {
              status = 'needs_review';
              errorCode = 'CARGO_MANIFEST_OCR_LAYOUT_REQUIRES_REVIEW';
            } else {
              fieldExtraction = extractCargoManifestFields({ pages: extracted.layoutPages, ocrEngine: extracted.engine });
              status = 'needs_review';
              errorCode = 'HUMAN_REVIEW_REQUIRED';
            }
          } else if (classification.type === 'delivery_order') {
            fieldExtraction = extractDeliveryOrderFields({ pages: sourcePages, ocrEngine: extracted.engine });
            status = 'needs_review';
            errorCode = 'HUMAN_REVIEW_REQUIRED';
          } else if (classification.type === 'certificate_of_origin') {
            fieldExtraction = extractCertificateOfOriginFields({ pages: sourcePages, ocrEngine: extracted.engine });
            status = 'needs_review';
            errorCode = 'HUMAN_REVIEW_REQUIRED';
          } else {
            status = 'needs_review';
            errorCode = 'FIELD_EXTRACTION_NOT_AVAILABLE_FOR_DOCUMENT_TYPE';
          }
        }
      }
    }
    if (extracted.text.length < 40 && !errorCode) errorCode = 'INSUFFICIENT_TEXT_FOR_CLASSIFICATION';
    if (errorCode && !NEEDS_REVIEW_CODES.has(errorCode)) errorCode = 'DOCUMENT_PROCESSING_REQUIRES_REVIEW';

    lease.assertOwned();
    if (fieldExtraction) {
      await persistExtractedFields(adminClient, { run: input.run, extraction: { ...fieldExtraction, documentType: classification.type }, extractionEngine: 'deterministic_label_rules', extractionEngineVersion: fieldExtraction.schemaVersion, persistProvenance });
      lease.assertOwned();
    }
    await finishProcessingRun(adminClient, {
      run: input.run, jobId: job.id, workerId, documentType: classification.type, rawTextSha256, status,
      errorCode, ocrEngine: extracted.engine, ocrEngineVersion: extracted.engineVersion,
    });
    attemptOutcome = 'succeeded';
    return { jobId: job.id, documentId: input.document.id, runId: input.run.id, status, classification: classification.type, extractedFieldCount: fieldExtraction?.fields.length ?? 0, evidenceCount: fieldExtraction?.evidence.length ?? 0, errorCode };
  } catch (error) {
    const code = /^[A-Z0-9_]{3,80}$/.test(error.message) ? error.message : 'DOCUMENT_PROCESSING_FAILED';
    attemptErrorCode = code;
    attemptOutcome = classifyJobFailure(code)==='dead_letter'?'permanent_failure':'retryable_failure';
    if (!runForRecovery) {
      const { data } = await adminClient.from('document_processing_runs')
        .select('id,tenant_id,document_id,document_version_id,run_number,status')
        .eq('id', job.entity_id).eq('tenant_id', job.tenant_id).maybeSingle();
      if (data) runForRecovery = data;
    }
    if (runForRecovery) {
      try { await failProcessingAttempt(adminClient, { job, workerId, run: runForRecovery, errorCode: code }); }
      catch { /* Lease loss or DB outage must not be hidden by secondary recovery failure. */ }
    } else {
      try { await failJob(adminClient, { jobId: job.id, workerId, errorCode: code }); }
      catch { /* The job will be recovered by its lease expiry if the DB is unavailable. */ }
    }
    throw error;
  } finally {
    lease.stop();
    try { await adminClient.from('job_attempt_history').insert({tenant_id:job.tenant_id,job_id:job.id,attempt_number:Math.max(1,Number(job.attempts??1)),worker_id:workerId,started_at:attemptStartedAt,finished_at:new Date().toISOString(),outcome:attemptOutcome,error_code:attemptErrorCode,duration_ms:Math.max(0,Date.now()-Date.parse(attemptStartedAt))}); } catch { /* durable job lease remains the recovery source if telemetry persistence fails */ }
  }
}

export async function runDocumentProcessingBatch({ adminClient, workerId, limit = 2, leaseSeconds = 120, ocrProvider = null, requireSecurityScan = false, persistProvenance = false }) {
  const jobs = await claimDocumentProcessingJobs(adminClient, { workerId, limit, leaseSeconds });
  const results = await Promise.all(jobs.map(async (job) => {
    try { return { ok: true, result: await processDocumentProcessingJob({ adminClient, job, workerId, ocrProvider, requireSecurityScan, persistProvenance }) }; }
    catch (error) { return { ok: false, jobId: job.id, errorCode: error.code ?? error.message }; }
  }));
  return { claimed: jobs.length, results };
}
