import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectDocument } from '../src/core/file-inspection.mjs';
import { createImmutableStorageKey } from '../src/core/storage-key.mjs';
import { createInboundIdempotencyKey } from '../src/core/idempotency.mjs';
import { validateRequiredFields, assertCanGenerateOutput } from '../src/core/validation.mjs';
const tenant='123e4567-e89b-42d3-a456-426614174000', doc='123e4567-e89b-42d3-a456-426614174001';

test('PDF content is recognized and exact bytes are hashed', () => { const b=Buffer.from('%PDF-1.7\nsource'); const r=inspectDocument({bytes:b,originalFilename:'manifest.pdf',declaredMediaType:'application/pdf'}); assert.equal(r.detectedMediaType,'application/pdf'); assert.equal(r.byteSize,b.length); assert.equal(r.sha256Hex.length,64); });
test('extension/content mismatch is rejected', () => assert.throws(()=>inspectDocument({bytes:Buffer.from('%PDF-1.7'),originalFilename:'manifest.jpg'}), e=>e.code==='EXTENSION_CONTENT_MISMATCH'));
test('empty and oversized files are rejected', () => { assert.throws(()=>inspectDocument({bytes:Buffer.alloc(0),originalFilename:'x.pdf'}),e=>e.code==='EMPTY_FILE'); assert.throws(()=>inspectDocument({bytes:Buffer.alloc(11),originalFilename:'x.pdf',maxBytes:10}),e=>e.code==='FILE_TOO_LARGE'); });
test('unsafe names and unknown archive payloads are rejected', () => { assert.throws(()=>inspectDocument({bytes:Buffer.from('%PDF-1.7'),originalFilename:'../x.pdf'}),e=>e.code==='UNSAFE_FILENAME'); assert.throws(()=>inspectDocument({bytes:Buffer.from([0x50,0x4b,0x03,0x04]),originalFilename:'payload.zip'}),e=>e.code==='UNKNOWN_FILE_CONTENT'); });
test('storage path starts with tenant UUID and is immutable by content hash', () => { const key=createImmutableStorageKey({tenantId:tenant,documentId:doc,versionNumber:1,sha256Hex:'a'.repeat(64),extension:'pdf'}); assert.equal(key,`${tenant}/${doc}/v1/${'a'.repeat(64)}.pdf`); });
test('invalid tenant identifier is rejected', () => assert.throws(()=>createImmutableStorageKey({tenantId:'bad',documentId:doc,versionNumber:1,sha256Hex:'a'.repeat(64),extension:'pdf'}),/UUID/));
test('duplicate provider events produce the same idempotency key', () => { const v={tenantId:tenant,provider:'whatsapp',providerEventId:'wamid.123',payloadBytes:Buffer.from('body')}; assert.equal(createInboundIdempotencyKey(v),createInboundIdempotencyKey(v)); });
test('missing required values become blockers', () => { const r=validateRequiredFields({shipper:'Acme'},[{field:'shipper',required:true},{field:'consignee',required:true}]); assert.equal(r.length,1); assert.equal(r[0].severity,'blocker'); assert.equal(r[0].field,'consignee'); });
test('output is blocked until approval and validation pass', () => { assert.throws(()=>assertCanGenerateOutput({approved:false,hasUnresolvedBlockers:false,hasMissingRequiredFields:false}),/OUTPUT_NOT_APPROVED/); assert.throws(()=>assertCanGenerateOutput({approved:true,hasUnresolvedBlockers:true,hasMissingRequiredFields:false}),/UNRESOLVED_VALIDATION_BLOCKERS/); assert.throws(()=>assertCanGenerateOutput({approved:true,hasUnresolvedBlockers:false,hasMissingRequiredFields:true}),/REQUIRED_FIELDS_MISSING/); });

import { createHmac } from 'node:crypto';
import { verifyMetaWebhookSignature, parseVerifiedJsonWebhook } from '../src/core/webhook-security.mjs';
import { buildInboundEventRecord, buildProcessingJobRecord } from '../src/core/intake-contract.mjs';

test('Meta webhook signature is checked against raw bytes', () => {
  const rawBody=Buffer.from('{"entry":[]}'), secret='test-app-secret';
  const signature='sha256='+createHmac('sha256',secret).update(rawBody).digest('hex');
  assert.equal(verifyMetaWebhookSignature({rawBody,signatureHeader:signature,appSecret:secret}),true);
  assert.equal(verifyMetaWebhookSignature({rawBody,signatureHeader:signature,appSecret:'wrong'}),false);
  assert.throws(()=>parseVerifiedJsonWebhook({rawBody,signatureHeader:'sha256='+'0'.repeat(64),appSecret:secret}),e=>e.code==='WEBHOOK_SIGNATURE_INVALID');
});
test('verified intake event maps to current inbound_events schema', () => {
  const record=buildInboundEventRecord({tenantId:tenant,integrationId:doc,provider:'meta_whatsapp',providerEventId:'wamid.abc',channel:'whatsapp',rawPayload:Buffer.from('raw'),payloadMetadata:{attachmentCount:1}});
  assert.equal(record.tenant_id,tenant); assert.equal(record.integration_id,doc); assert.equal(record.status,'registered'); assert.equal(record.idempotency_key.length,64);
});
test('processing job maps to current jobs schema and deterministic key', () => {
  const input={tenantId:tenant,entityType:'document',entityId:doc,stage:'inspect_file',inputVersion:1,configVersion:1};
  const record=buildProcessingJobRecord(input);
  assert.equal(record.status,'queued'); assert.equal(record.attempts,0); assert.equal(record.idempotency_key,`document:${doc}:inspect_file:i1:c1`);
  assert.equal(buildProcessingJobRecord(input).idempotency_key,record.idempotency_key);
});
