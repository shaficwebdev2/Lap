import { createHash } from 'node:crypto';
import { isUUID } from '../core/validation.mjs';

const BUCKET = 'shipment-documents';

/** Atomically registers one provider event, all its attachments, and one job. */
export async function registerInboundIntake(client, input) {
  if (!isUUID(input.tenantId) || !isUUID(input.integrationId)) throw new Error('INVALID_TENANT_OR_INTEGRATION_ID');
  if (!Buffer.isBuffer(input.rawPayload)) throw new Error('RAW_PAYLOAD_BYTES_REQUIRED');
  const attachments = input.attachments ?? [{
    providerAttachmentId: input.providerAttachmentId ?? null,
    originalFilename: input.originalFilename,
    declaredMediaType: input.declaredMediaType ?? null,
    declaredSizeBytes: input.rawPayload.length,
  }];
  if (!Array.isArray(attachments) || attachments.length < 1 || attachments.length > 25) throw new Error('ATTACHMENT_COUNT_OUT_OF_RANGE');
  const normalized = attachments.map((a) => {
    if (!a || typeof a.originalFilename !== 'string' || !a.originalFilename.trim() || a.originalFilename.length > 240 || /[\\/\0]/.test(a.originalFilename)) throw new Error('INVALID_ATTACHMENT_FILENAME');
    const size = a.declaredSizeBytes ?? null;
    if (size !== null && (!Number.isSafeInteger(size) || size < 0 || size > 50 * 1024 * 1024)) throw new Error('INVALID_ATTACHMENT_SIZE');
    return {
      provider_attachment_id: a.providerAttachmentId ?? null,
      original_filename: a.originalFilename.trim(),
      declared_media_type: a.declaredMediaType ?? null,
      declared_size_bytes: size,
    };
  });
  const { data, error } = await client.rpc('register_inbound_intake_v2', {
    p_tenant_id: input.tenantId,
    p_integration_id: input.integrationId,
    p_provider: input.provider,
    p_provider_event_id: input.providerEventId,
    p_idempotency_key: input.idempotencyKey,
    p_channel: input.channel === 'manual_upload' ? 'manual' : input.channel,
    p_payload_metadata: input.payloadMetadata ?? {},
    p_correlation_id: input.correlationId ?? null,
    p_attachments: normalized,
    p_job_stage: 'attachment_ingest',
  });
  if (error) throw new Error(`INBOUND_REGISTRATION_FAILED:${error.code ?? 'UNKNOWN'}`);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.inbound_event_id || !Array.isArray(row.attachment_ids) || row.attachment_ids.length !== attachments.length || !row.job_id) throw new Error('INBOUND_REGISTRATION_EMPTY_OR_INCOMPLETE_RESULT');
  return row;
}

/** Upload is create-only: no overwrite/upsert. Caller must use the server admin client. */
export async function uploadOriginalDocument(client, { tenantId, objectKey, bytes, contentType, sha256 }) {
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw new Error('UPLOAD_BYTES_REQUIRED');
  if (!isUUID(tenantId) || typeof objectKey !== 'string') throw new Error('INVALID_STORAGE_OBJECT_KEY');
  const parts = objectKey.split('/');
  const extension = parts[3]?.split('.').at(-1)?.toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sha256 ?? '') || createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('UPLOAD_SHA256_MISMATCH');
  if (parts.length !== 4 || parts[0] !== tenantId || parts.some(part => !part || part === '.' || part === '..') || !/^v[1-9][0-9]*$/.test(parts[2]) || parts[3] !== `${sha256}.${extension}` || !/^(pdf|jpe?g|png|tiff?|webp|csv|xml)$/.test(extension ?? '')) {
    throw new Error('INVALID_STORAGE_OBJECT_KEY');
  }
  const { data, error } = await client.storage.from(BUCKET).upload(objectKey, bytes, {
    contentType, upsert: false,
    metadata: { sha256, immutable: true },
  });
  if (!error) return data;
  // A previous attempt may have uploaded the exact bytes but failed before the
  // database handoff. Reconcile only by downloading and hashing the existing object.
  const status = Number(error.statusCode);
  if (status === 409 || /already exists|duplicate/i.test(error.message ?? '')) {
    const existing = await client.storage.from(BUCKET).download(objectKey);
    if (existing.error || !existing.data) throw new Error('ORIGINAL_UPLOAD_CONFLICT_UNVERIFIED');
    const existingBytes = Buffer.from(await existing.data.arrayBuffer());
    const existingHash = createHash('sha256').update(existingBytes).digest('hex');
    if (existingHash !== sha256 || existingBytes.length !== bytes.length) throw new Error('ORIGINAL_UPLOAD_IMMUTABILITY_CONFLICT');
    return { path: objectKey, reconciled: true };
  }
  throw new Error(`ORIGINAL_UPLOAD_FAILED:${error.statusCode ?? 'UNKNOWN'}`);
}

export async function claimProcessingJobs(client, { workerId, limit = 5, leaseSeconds = 90 }) {
  const { data, error } = await client.rpc('claim_attachment_ingest_jobs', {
    p_worker_id: workerId, p_limit: limit, p_lease_seconds: leaseSeconds,
  });
  if (error) throw new Error(`JOB_CLAIM_FAILED:${error.code ?? 'UNKNOWN'}`);
  return data ?? [];
}

/** Persist the verified object location and digest without allowing a later overwrite. */
export async function markInboundAttachmentStored(client, { tenantId, attachmentId, objectKey, sha256, byteSize, detectedMediaType }) {
  const { data, error } = await client.rpc('mark_inbound_attachment_stored', {
    p_tenant_id: tenantId, p_attachment_id: attachmentId, p_storage_object_key: objectKey,
    p_sha256_hex: sha256, p_actual_size_bytes: byteSize, p_detected_media_type: detectedMediaType,
  });
  if (error) throw new Error(`ATTACHMENT_STORAGE_RECORD_FAILED:${error.code ?? 'UNKNOWN'}`);
  if (data !== true) throw new Error('ATTACHMENT_STORAGE_RECORD_NOT_CONFIRMED');
  return true;
}

/** Persist a mailbox notification and its integration-scoped worker job atomically. */
export async function registerIntegrationSyncRequest(client, { tenantId, integrationId, provider, notificationKey, payload }) {
  if (!isUUID(tenantId) || !isUUID(integrationId)) throw new Error('INVALID_SYNC_TENANT_OR_INTEGRATION_ID');
  if (!['gmail','microsoft_graph'].includes(provider)) throw new Error('SYNC_PROVIDER_UNSUPPORTED');
  if (typeof notificationKey !== 'string' || !notificationKey.trim() || notificationKey.length > 512) throw new Error('SYNC_NOTIFICATION_KEY_INVALID');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('SYNC_PAYLOAD_INVALID');
  const { data, error } = await client.rpc('register_integration_sync_request', {
    p_tenant_id: tenantId, p_integration_id: integrationId, p_provider: provider,
    p_notification_key: notificationKey, p_payload: payload,
  });
  if (error) throw new Error(`INTEGRATION_SYNC_REGISTRATION_FAILED:${error.code ?? 'UNKNOWN'}`);
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.request_id || !row?.job_id) throw new Error('INTEGRATION_SYNC_REGISTRATION_INCOMPLETE');
  return row;
}

export async function claimIntegrationSyncJobs(client, { workerId, limit = 5, leaseSeconds = 90 }) {
  const { data, error } = await client.rpc('claim_integration_sync_jobs', {
    p_worker_id: workerId, p_limit: limit, p_lease_seconds: leaseSeconds,
  });
  if (error) throw new Error(`INTEGRATION_SYNC_CLAIM_FAILED:${error.code ?? 'UNKNOWN'}`);
  return data ?? [];
}
