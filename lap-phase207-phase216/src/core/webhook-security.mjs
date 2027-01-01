import { createHmac, timingSafeEqual } from 'node:crypto';

/** Verify Meta's X-Hub-Signature-256 against the exact raw request bytes. */
export function verifyMetaWebhookSignature({ rawBody, signatureHeader, appSecret }) {
  if (!Buffer.isBuffer(rawBody) || !appSecret || typeof signatureHeader !== 'string') return false;
  const match = /^sha256=([a-f0-9]{64})$/i.exec(signatureHeader.trim());
  if (!match) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest();
  const received = Buffer.from(match[1], 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

/** Verify signatures before parsing JSON or persisting a webhook event. */
export function parseVerifiedJsonWebhook({ rawBody, signatureHeader, appSecret }) {
  if (!verifyMetaWebhookSignature({ rawBody, signatureHeader, appSecret })) {
    const error = new Error('WEBHOOK_SIGNATURE_INVALID');
    error.code = 'WEBHOOK_SIGNATURE_INVALID';
    throw error;
  }
  try { return JSON.parse(rawBody.toString('utf8')); }
  catch {
    const error = new Error('WEBHOOK_JSON_INVALID');
    error.code = 'WEBHOOK_JSON_INVALID';
    throw error;
  }
}
