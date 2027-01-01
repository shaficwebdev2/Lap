import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { claimDocumentProcessingJobs, downloadAndVerifyOriginal, finishProcessingRun, failDocumentProcessingJob, persistExtractedFields } from '../src/infra/document-processing-repository.mjs';

const bytes = Buffer.from('%PDF-1.7\nexample bytes');
const hash = createHash('sha256').update(bytes).digest('hex');

test('document-processing claim uses the dedicated bounded RPC', async () => {
  let call;
  const client = { rpc: async (...args) => { call = args; return { data: [{ id: 'job-1' }], error: null }; } };
  const jobs = await claimDocumentProcessingJobs(client, { workerId: 'worker-123', limit: 3, leaseSeconds: 120 });
  assert.equal(jobs.length, 1);
  assert.equal(call[0], 'claim_document_processing_jobs');
  assert.deepEqual(call[1], { p_worker_id: 'worker-123', p_limit: 3, p_lease_seconds: 120 });
});

test('original download is accepted only when byte count and SHA-256 match immutable metadata', async () => {
  const client = { storage: { from: (bucket) => ({ download: async (key) => {
    assert.equal(bucket, 'shipment-documents'); assert.equal(key, 'tenant/doc.pdf');
    return { data: new Blob([bytes]), error: null };
  } }) } };
  const result = await downloadAndVerifyOriginal(client, { storage_bucket: 'shipment-documents', storage_object_key: 'tenant/doc.pdf', byte_size: bytes.length, sha256_hex: hash });
  assert.equal(result.sha256, hash);
  const mismatch = await assert.rejects(downloadAndVerifyOriginal(client, { storage_bucket: 'shipment-documents', storage_object_key: 'tenant/doc.pdf', byte_size: bytes.length + 1, sha256_hex: hash }));
  assert.equal(mismatch, undefined);
});

test('document processing finalization uses one atomic lease-checked RPC', async () => {
  let call;
  const client = { rpc: async (...args) => { call = args; return { data: true, error: null }; } };
  await finishProcessingRun(client, { run: { id: 'run-1', tenant_id: 'tenant-1' }, jobId: 'job-1', workerId: 'worker-1', documentType: 'bill_of_lading', rawTextSha256: hash, status: 'succeeded' });
  assert.equal(call[0], 'finalize_document_processing_job');
  assert.equal(call[1].p_job_id, 'job-1');
  assert.equal(call[1].p_worker_id, 'worker-1');
});

test('document processing retry and run reset use an atomic failure RPC', async () => {
  let call;
  const client = { rpc: async (...args) => { call = args; return { data: 'retry_wait', error: null }; } };
  const result = await failDocumentProcessingJob(client, { run: { id: 'run-1', tenant_id: 'tenant-1' }, jobId: 'job-1', workerId: 'worker-1', errorCode: 'PDF_TEXT_EXTRACTION_FAILED', retryDelaySeconds: 60 });
  assert.equal(result, 'retry_wait');
  assert.equal(call[0], 'fail_document_processing_job');
  assert.equal(call[1].p_retry_delay_seconds, 60);
});


test('field extraction persistence sends a versioned atomic tenant-scoped payload', async () => {
  let call;
  const client = { rpc: async (...args) => { call = args; return { data: { persisted: true, field_count: 2, evidence_count: 1 }, error: null }; } };
  const extraction = { schemaVersion: 'bol-v1.0.0', fields: [{ field_name: 'shipper', candidate_index: 1, field_state: 'present', value_json: 'Example Ltd', confidence_status: 'uncalibrated' }, { field_name: 'consignee', candidate_index: 1, field_state: 'missing', value_json: null, confidence_status: 'uncalibrated' }], evidence: [{ field_name: 'shipper', candidate_index: 1, page_number: 1, source_text: 'Shipper: Example Ltd', evidence_kind: 'digital_pdf_text' }] };
  const result = await persistExtractedFields(client, { run: { id: 'run-1', tenant_id: 'tenant-1' }, extraction, extractionEngine: 'deterministic_label_rules', extractionEngineVersion: 'bol-v1.0.0' });
  assert.equal(result.persisted, true);
  assert.equal(call[0], 'persist_document_extracted_fields');
  assert.equal(call[1].p_tenant_id, 'tenant-1');
  assert.equal(call[1].p_fields.length, 2);
  assert.equal(call[1].p_evidence.length, 1);
});

test('field extraction persistence fails closed when the atomic database RPC rejects the payload', async () => {
  const client = { rpc: async () => ({ data: null, error: { code: '22023' } }) };
  await assert.rejects(persistExtractedFields(client, { run: { id: 'run-1', tenant_id: 'tenant-1' }, extraction: { schemaVersion: 'bol-v1.0.0', fields: [{ field_name: 'shipper' }], evidence: [] } }), /FIELD_EXTRACTION_PERSIST_FAILED/);
});
