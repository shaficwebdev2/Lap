import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = async (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('manual upload authenticates tenant membership before accepting bytes and queues asynchronous intake', async () => {
  const [http, service] = await Promise.all([source('src/http/manual-upload.mjs'), source('src/services/manual-upload.mjs')]);
  assert.ok(http.indexOf('authorizeManualUpload') < http.indexOf('readRawBody(request'));
  assert.match(http, /reserveUpload\(declaredBytes\)/);
  assert.match(http, /statusCode: 202/);
  assert.match(service, /intakeQueued: true/);
  assert.match(service, /Do not finalize the attachment-ingest job here/);
});

test('intake worker requires a scanner by default and refuses to materialize if scanning fails', async () => {
  const [worker, entry] = await Promise.all([source('src/services/intake-worker.mjs'), source('src/worker.mjs')]);
  assert.match(entry, /requireSecurityScan: process\.env\.REQUIRE_DOCUMENT_SECURITY_SCAN !== 'false'/);
  assert.match(worker, /if\(requireSecurityScan&&!fileScanner\)throw new Error\('MALWARE_SCANNER_NOT_CONFIGURED'\)/);
  assert.ok(worker.indexOf('if (firstError) throw firstError;') < worker.indexOf('materialize_documents_for_inbound_event'));
});

test('quarantined or unavailable documents cannot enter OCR processing', async () => {
  const [worker, security] = await Promise.all([source('src/services/document-processing-worker.mjs'), source('src/services/document-security.mjs')]);
  assert.match(worker, /scan_status !== 'clean' \|\| !scan\.released_at \|\| scan\.sha256_hex !== input\.version\.sha256_hex/);
  assert.match(worker, /DOCUMENT_SCAN_NOT_RELEASED/);
  assert.match(security, /scanResult\.status==='clean'/);
  assert.match(security, /create_document_quarantine_exception/);
  assert.match(security, /if\(scanResult\.status==='clean'\)[\s\S]*?release_clean_document_version_system[\s\S]*?else[\s\S]*?create_document_quarantine_exception/);
});

test('document extraction remains human-review-first for supported document types', async () => {
  const worker = await source('src/services/document-processing-worker.mjs');
  for (const type of ['bill_of_lading','commercial_invoice','packing_list','cargo_manifest','delivery_order','certificate_of_origin']) {
    assert.ok(worker.includes(`'${type}'`), `missing extraction branch for ${type}`);
  }
  assert.match(worker, /status = 'needs_review'/);
  assert.match(worker, /HUMAN_REVIEW_REQUIRED/);
  assert.match(worker, /NON_ENGLISH_OR_MIXED_DOCUMENT/);
});

test('shipment output gate binds approval and validation to the exact current revision', async () => {
  const output = await source('src/services/output-generation.mjs');
  assert.match(output, /shipment\.current_revision/);
  assert.match(output, /approval\.revision_number!==current\.revision_number/);
  assert.match(output, /approval\.revision_hash!==current\.revision_hash/);
  assert.match(output, /run\.revision_hash!==current\.revision_hash/);
  assert.match(output, /UNRESOLVED_VALIDATION_BLOCKERS/);
  assert.match(output, /UNRESOLVED_SHIPMENT_CONFLICTS/);
});

test('ASYCUDA XML requires a published tenant profile and matching XSD validation before storage', async () => {
  const output = await source('src/services/output-generation.mjs');
  const xmlStart = output.indexOf('export async function generateXmlOutput');
  const xmlEnd = output.indexOf('export async function listShipmentOutputs', xmlStart);
  const xml = output.slice(xmlStart, xmlEnd);
  assert.match(xml, /targetSystem:'asycuda_world'/);
  assert.match(xml, /profile\.is_active|loadActiveOutputProfile/);
  assert.match(xml, /OUTPUT_XSD_HASH_MISMATCH/);
  assert.match(xml, /await validateXmlAgainstXsdImpl/);
  assert.ok(xml.indexOf('await validateXmlAgainstXsdImpl') < xml.indexOf('storage.upload'));
  assert.match(xml, /review_record_generated_output_v3/);
  assert.doesNotMatch(xml, /submit.*asycuda|asycuda.*submit/i);
});

test('output downloads are tenant-scoped, permission-checked and short-lived', async () => {
  const output = await source('src/services/output-generation.mjs');
  assert.match(output, /permission:'outputs\.download'/);
  assert.match(output, /\.eq\('tenant_id',tenantId\)\.eq\('id',outputId\)/);
  assert.match(output, /const prefix=`\$\{tenantId\}\/\$\{output\.shipment_id\}\/revision-`/);
  assert.match(output, /createSignedUrl\(output\.storage_object_key,120\)/);
});

test('company review screen exposes source documents, extracted fields, blockers and connected actions', async () => {
  const [html, js] = await Promise.all([source('public/review.html'), source('public/review.js')]);
  assert.match(html, /id="review-panel"/);
  for (const action of ['generate-csv','generate-xml','request-info','run-validation','approve-shipment','return-shipment','reject-shipment']) {
    assert.ok(js.includes(`$('${action}')`) || js.includes(`id="${action}"`), `missing action binding for ${action}`);
  }
  assert.match(js, /Original documents/);
  assert.match(js, /Extracted data/);
  assert.match(js, /Cross-document conflicts/);
  assert.match(js, /Validation and blockers/);
});

test('platform worker defaults keep demo processing disabled and security scanning enabled', async () => {
  const worker = await source('src/worker.mjs');
  assert.match(worker, /ENABLE_DEMO_PROCESSING === 'true'/);
  assert.match(worker, /REQUIRE_DOCUMENT_SECURITY_SCAN !== 'false'/);
  assert.match(worker, /ENABLE_DURABLE_INTAKE_RECEIPTS !== 'false'/);
  assert.match(worker, /ENABLE_FIELD_PROVENANCE !== 'false'/);
});
