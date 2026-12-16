import { createHash } from 'node:crypto';
export function createInboundIdempotencyKey({ tenantId, provider, providerEventId = null, payloadBytes }) {
  if (!tenantId || !provider || !Buffer.isBuffer(payloadBytes)) throw new Error('Tenant, provider, and payload bytes are required.');
  const contentHash = createHash('sha256').update(payloadBytes).digest('hex');
  const identity = providerEventId?.trim() ? `${tenantId}\n${provider}\nevent:${providerEventId.trim()}` : `${tenantId}\n${provider}\nsha256:${contentHash}`;
  return createHash('sha256').update(identity).digest('hex');
}
