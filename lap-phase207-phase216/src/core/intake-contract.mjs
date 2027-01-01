import { randomUUID } from 'node:crypto';
import { createInboundIdempotencyKey } from './idempotency.mjs';
import { isUUID } from './validation.mjs';

const CHANNELS = new Set(['whatsapp', 'email', 'manual_upload']);
const DB_CHANNEL = { whatsapp: 'whatsapp', email: 'email', manual_upload: 'manual' };
const PROVIDERS = new Set(['meta_whatsapp', 'gmail', 'microsoft_graph', 'manual']);

/** Maps a verified provider event to the exact required inbound_events insert contract. */
export function buildInboundEventRecord(input) {
  if (!isUUID(input.tenantId) || !isUUID(input.integrationId)) throw new Error('INVALID_TENANT_OR_INTEGRATION_ID');
  if (!CHANNELS.has(input.channel) || !PROVIDERS.has(input.provider)) throw new Error('UNSUPPORTED_INTAKE_CHANNEL_OR_PROVIDER');
  if (!Buffer.isBuffer(input.rawPayload)) throw new Error('RAW_PAYLOAD_BYTES_REQUIRED');
  if (typeof input.providerEventId !== 'string' || input.providerEventId.trim().length === 0) throw new Error('PROVIDER_EVENT_ID_REQUIRED');
  const correlationId = input.correlationId ?? randomUUID();
  if (!isUUID(correlationId)) throw new Error('INVALID_CORRELATION_ID');
  return {
    tenant_id: input.tenantId,
    integration_id: input.integrationId,
    provider: input.provider,
    provider_event_id: input.providerEventId.trim(),
    idempotency_key: createInboundIdempotencyKey({ tenantId: input.tenantId, provider: input.provider, providerEventId: input.providerEventId, payloadBytes: input.rawPayload }),
    channel: DB_CHANNEL[input.channel],
    received_at: (input.receivedAt ?? new Date()).toISOString(),
    payload_metadata: input.payloadMetadata ?? {},
    status: 'registered',
    correlation_id: correlationId,
  };
}

/** Job shape aligns with the existing jobs table; insert must use DB uniqueness on tenant_id + idempotency_key. */
export function buildProcessingJobRecord(input) {
  if (!isUUID(input.tenantId) || !isUUID(input.entityId)) throw new Error('INVALID_JOB_TENANT_OR_ENTITY_ID');
  if (!['inbound_event', 'document', 'shipment'].includes(input.entityType)) throw new Error('UNSUPPORTED_JOB_ENTITY_TYPE');
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(input.stage)) throw new Error('INVALID_JOB_STAGE');
  for (const [key, value] of [['inputVersion', input.inputVersion], ['configVersion', input.configVersion]]) {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error(`INVALID_${key.toUpperCase()}`);
  }
  const idempotencyKey = `${input.entityType}:${input.entityId}:${input.stage}:i${input.inputVersion}:c${input.configVersion}`;
  return {
    tenant_id: input.tenantId,
    entity_type: input.entityType,
    entity_id: input.entityId,
    stage: input.stage,
    input_version: input.inputVersion,
    config_version: input.configVersion,
    idempotency_key: idempotencyKey,
    status: 'queued',
    attempts: 0,
    max_attempts: input.maxAttempts ?? 8,
    available_at: (input.availableAt ?? new Date()).toISOString(),
  };
}
