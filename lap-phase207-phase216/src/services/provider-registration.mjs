import { createInboundIdempotencyKey } from '../core/idempotency.mjs';
import { registerInboundIntake } from '../infra/intake-repository.mjs';
import { randomUUID } from 'node:crypto';

/** Fast webhook path: persist event + attachment descriptors + queue job, do not download media here. */
export async function registerProviderEvent({ adminClient, tenantId, integrationId, provider, channel, providerEventId, rawPayload, payloadMetadata, attachments, correlationId = randomUUID() }) {
  if (!Buffer.isBuffer(rawPayload) || rawPayload.length === 0) throw new Error('RAW_PROVIDER_PAYLOAD_REQUIRED');
  const idempotencyKey = createInboundIdempotencyKey({ tenantId, provider, providerEventId, payloadBytes: rawPayload });
  return registerInboundIntake(adminClient, {
    tenantId, integrationId, provider, channel, providerEventId, idempotencyKey,
    rawPayload, payloadMetadata, correlationId, attachments,
  });
}

import { parseGmailAttachmentMetadata, parseGraphAttachmentMetadata } from '../providers/email-parsers.mjs';

export async function registerGmailMessage({ adminClient, tenantId, integrationId, message, rawPayload }) {
  const attachments = parseGmailAttachmentMetadata(message);
  if (attachments.length === 0) return { ignored: true, reason: 'NO_FILE_ATTACHMENTS' };
  const stablePayload = Buffer.isBuffer(rawPayload) ? rawPayload : Buffer.from(JSON.stringify({ id: message.id, threadId: message.threadId, historyId: message.historyId, attachments }));
  return registerProviderEvent({
    adminClient, tenantId, integrationId, provider: 'gmail', channel: 'email', providerEventId: message.id,
    rawPayload: stablePayload,
    payloadMetadata: { messageId: message.id, threadId: message.threadId ?? null, internalDate: message.internalDate ?? null },
    attachments,
  });
}

export async function registerGraphMessage({ adminClient, tenantId, integrationId, message, rawPayload }) {
  const attachments = parseGraphAttachmentMetadata(message);
  if (attachments.length === 0) return { ignored: true, reason: 'NO_FILE_ATTACHMENTS' };
  const stablePayload = Buffer.isBuffer(rawPayload) ? rawPayload : Buffer.from(JSON.stringify({ id: message.id, receivedDateTime: message.receivedDateTime ?? null, attachments }));
  return registerProviderEvent({
    adminClient, tenantId, integrationId, provider: 'microsoft_graph', channel: 'email', providerEventId: message.id,
    rawPayload: stablePayload,
    payloadMetadata: { messageId: message.id, receivedDateTime: message.receivedDateTime ?? null },
    attachments,
  });
}
