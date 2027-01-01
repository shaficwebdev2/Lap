import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { processDocumentProcessingJob } from '../src/services/document-processing-worker.mjs';

function fixture(mediaType, bytes) {
  const tenantId = '123e4567-e89b-42d3-a456-426614174000';
  const documentId = '123e4567-e89b-42d3-a456-426614174001';
  const versionId = '123e4567-e89b-42d3-a456-426614174002';
  const runId = '123e4567-e89b-42d3-a456-426614174003';
  const jobId = '123e4567-e89b-42d3-a456-426614174004';
  const hash = createHash('sha256').update(bytes).digest('hex');
  const run = { id: runId, tenant_id: tenantId, document_id: documentId, document_version_id: versionId, run_number: 1, status: 'queued' };
  const version = { id: versionId, tenant_id: tenantId, document_id: documentId, version_number: 1, storage_bucket: 'shipment-documents', storage_object_key: `${tenantId}/test/file`, sha256_hex: hash, byte_size: bytes.length, detected_media_type: mediaType, immutable: true };
  const document = { id: documentId, tenant_id: tenantId, document_type: 'unknown', current_version: 1 };
  const calls = { finalized: null, persisted: null, heartbeat: 0, failures: 0 };
  const client = {
    from(table) {
      let operation = 'select';
      const builder = {
        select() { return this; },
        update() { operation = 'update'; return this; },
        eq() { return this; },
        gt() { return this; },
        order() { return this; },
        async single() {
          const data = table === 'document_processing_runs' ? run : table === 'document_versions' ? version : document;
          return { data, error: null };
        },
        async maybeSingle() {
          if (table === 'jobs' && operation === 'update') calls.heartbeat++;
          return { data: { id: jobId }, error: null };
        },
      };
      return builder;
    },
    storage: { from: () => ({ download: async () => ({ data: new Blob([bytes]), error: null }) }) },
    rpc: async (name, args) => {
      if (name === 'finalize_document_processing_job') calls.finalized = args;
      if (name === 'persist_document_extracted_fields') { calls.persisted = args; return { data: { persisted: true, field_count: args.p_fields.length, evidence_count: args.p_evidence.length }, error: null }; }
      if (name === 'fail_document_processing_job') calls.failures++;
      return { data: name === 'finalize_document_processing_job' ? true : 'retry_wait', error: null };
    },
  };
  const job = { id: jobId, tenant_id: tenantId, entity_type: 'document_processing_run', entity_id: runId, stage: 'document_processing', status: 'leased', lease_owner: 'worker-1', attempts: 1 };
  return { client, job, calls };
}

const goodText = 'BILL OF LADING\nShipper: Example Export Ltd.\nConsignee: Example Import Ltd.\nNotify Party: Clearing Agent\nPort of Loading: Shanghai\nPort of Discharge: Mombasa\nDescription of goods: machinery parts, packed in containers, gross weight and shipping marks.';

test('document worker verifies and classifies a stored digital document before atomic completion', async () => {
  const bytes = Buffer.from(goodText, 'utf8');
  const f = fixture('text/csv', bytes);
  const result = await processDocumentProcessingJob({ adminClient: f.client, job: f.job, workerId: 'worker-1' });
  assert.equal(result.status, 'needs_review');
  assert.equal(result.classification, 'bill_of_lading');
  assert.equal(f.calls.finalized.p_document_type, 'bill_of_lading');
  assert.equal(f.calls.finalized.p_status, 'needs_review');
  assert.equal(f.calls.finalized.p_error_code, 'HUMAN_REVIEW_REQUIRED');
  assert.equal(f.calls.persisted.p_schema_version, 'bol-v1.0.0');
  assert.equal(f.calls.persisted.p_fields.length, 21);
  assert.equal(f.calls.failures, 0);
  assert.equal(f.calls.heartbeat, 1);
});

test('document worker holds image files for human review when OCR is not configured', async () => {
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const f = fixture('image/jpeg', bytes);
  const result = await processDocumentProcessingJob({ adminClient: f.client, job: f.job, workerId: 'worker-1' });
  assert.equal(result.status, 'needs_review');
  assert.equal(result.errorCode, 'IMAGE_REQUIRES_OCR');
  assert.equal(f.calls.finalized.p_status, 'needs_review');
  assert.equal(f.calls.finalized.p_error_code, 'IMAGE_REQUIRES_OCR');
});

test('commercial invoices are deterministically extracted and persisted for human review', async () => {
  const invoiceText = 'COMMERCIAL INVOICE\nExample Exporter Ltd Invoice No: INV-100\nSeller: Example Exporter Ltd\nBuyer: Example Importer Ltd\nDate: 15 April 2026\nDue: 15 May 2026\nBill to:\nExample Importer Ltd\nNet prices. Plus 20% VAT on the subtotal.\nSubtotal: 1,000.00 EUR\nTravel service: 2 × 100.00 EUR = 200.00 EUR\nVAT (20%): 200.00 EUR\nTOTAL: 1,200.00 EUR\nPayment terms: Net 30 days.';
  const f = fixture('text/csv', Buffer.from(invoiceText, 'utf8'));
  const result = await processDocumentProcessingJob({ adminClient: f.client, job: f.job, workerId: 'worker-1' });
  assert.equal(result.classification, 'commercial_invoice');
  assert.equal(result.status, 'needs_review');
  assert.equal(result.errorCode, 'HUMAN_REVIEW_REQUIRED');
  assert.equal(f.calls.persisted.p_schema_version, 'invoice-v1.0.0');
  assert.ok(f.calls.persisted.p_fields.some((field) => field.field_name === 'subtotal' && field.value_json === '1000.00'));
  assert.ok(f.calls.persisted.p_fields.some((field) => field.field_name === 'line_items' && field.value_json[0].amount === '200.00'));
  assert.ok(f.calls.persisted.p_fields.every((field) => field.review_required && field.confidence_status === 'uncalibrated'));
  assert.ok(f.calls.persisted.p_evidence.some((item) => item.field_name === 'total'));
});

test('certificate of origin is extracted and persisted for human review', async () => {
  const certificate = `CERTIFICATE OF ORIGIN\nCertificate No: HKGCC-2026-041876 Date of Issue: February 11, 2026\n1. Exporter (Name and Address): 2. Consignee (Name and Address):\nOceanic Trading Co., Ltd.                         Atlantic Freight Solutions Inc.\n88 Harbour Road, Wan Chai                         2400 Port Boulevard, Suite 300\nHong Kong SAR                                     Newark, NJ 07114, USA\n3. Country of Origin: 4. Country of Destination:\nPeople's Republic of China                       United States of America\n5. Transport Details: 6. Remarks:\nBy Sea — Hong Kong to Newark, NJ                  Invoice No: OTC-2026-00451\nVessel: MAERSK EDMONTON V.026E                    L/C No: LC-44820197\n7. Description of Goods:\nItem                      Marks & Numbers           Description               Qty                    HS Code\n1                         OTC/AFS/NWK               Stainless Steel Bolts M10x505,000 PCS            7318.15\n8. Certifying Authority:\nThe Hong Kong General Chamber of Commerce hereby certifies that the goods described above originate in the People's Republic of China.`;
  const f = fixture('text/csv', Buffer.from(certificate, 'utf8'));
  const result = await processDocumentProcessingJob({ adminClient: f.client, job: f.job, workerId: 'worker-1' });
  assert.equal(result.classification, 'certificate_of_origin');
  assert.equal(result.status, 'needs_review');
  assert.equal(result.errorCode, 'HUMAN_REVIEW_REQUIRED');
  assert.equal(f.calls.persisted.p_schema_version, 'certificate-of-origin-v1.0.0');
  assert.ok(f.calls.persisted.p_fields.some(field => field.field_name === 'country_of_origin' && field.value_json === "People's Republic of China"));
  assert.ok(f.calls.persisted.p_fields.every(field => field.review_required && field.confidence_status === 'uncalibrated'));
});
