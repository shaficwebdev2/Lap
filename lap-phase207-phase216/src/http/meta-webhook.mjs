import { timingSafeEqual } from 'node:crypto';
import { parseVerifiedJsonWebhook } from '../core/webhook-security.mjs';
import { parseMetaWebhook } from '../providers/meta-whatsapp.mjs';
import { registerProviderEvent } from '../services/provider-registration.mjs';

function constantTimeTextEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const left = Buffer.from(a); const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/** Framework-neutral Meta WhatsApp webhook handler. Supply raw bytes before JSON parsing. */
export async function handleMetaWebhook({ method, requestUrl, headers = {}, rawBody, adminClient, env = process.env, onError }) {
  if (method === 'GET') {
    const url = new URL(requestUrl, 'https://local.invalid');
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    if (mode === 'subscribe' && challenge && constantTimeTextEqual(token, env.META_WEBHOOK_VERIFY_TOKEN)) return { statusCode: 200, body: challenge, contentType: 'text/plain' };
    return { statusCode: 403, body: 'Forbidden', contentType: 'text/plain' };
  }
  if (method !== 'POST') return { statusCode: 405, body: 'Method Not Allowed', contentType: 'text/plain' };
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0 || rawBody.length > 2 * 1024 * 1024) return { statusCode: 413, body: 'Payload Too Large', contentType: 'text/plain' };
  const signature = headers['x-hub-signature-256'] ?? headers['X-Hub-Signature-256'];
  let payload;
  try { payload = parseVerifiedJsonWebhook({ rawBody, signatureHeader: signature, appSecret: env.META_APP_SECRET }); }
  catch { return { statusCode: 401, body: 'Invalid webhook signature or payload', contentType: 'text/plain' }; }
  let parsed;
  try { parsed = parseMetaWebhook(payload); }
  catch { return { statusCode: 400, body: 'Invalid webhook payload', contentType: 'text/plain' }; }
  if (parsed.length === 0) return { statusCode: 200, body: 'OK', contentType: 'text/plain' };
  const grouped = new Map();
  for (const item of parsed) {
    const key = `${item.phoneNumberId}:${item.providerEventId}`;
    const group = grouped.get(key) ?? { ...item, attachments: [] };
    group.attachments.push({ providerAttachmentId: item.providerAttachmentId, originalFilename: item.originalFilename, declaredMediaType: item.declaredMediaType, declaredSizeBytes: item.declaredSizeBytes });
    grouped.set(key, group);
  }
  try {
    const accepted = [];
    for (const group of grouped.values()) {
      const { data: integration, error } = await adminClient.from('integrations').select('id,tenant_id')
        .eq('provider', 'meta_whatsapp').eq('channel', 'whatsapp').eq('external_account_ref', group.phoneNumberId).eq('status', 'active').maybeSingle();
      if (error || !integration) throw new Error('ACTIVE_WHATSAPP_INTEGRATION_NOT_FOUND');
      const registered = await registerProviderEvent({
        adminClient, tenantId: integration.tenant_id, integrationId: integration.id,
        provider: 'meta_whatsapp', channel: 'whatsapp', providerEventId: group.providerEventId,
        rawPayload: rawBody, payloadMetadata: { phoneNumberId: group.phoneNumberId, sender: group.sender, messageTimestamp: group.messageTimestamp },
        attachments: group.attachments,
      });
      accepted.push({ eventId: registered.inbound_event_id, duplicate: registered.duplicate });
    }
    return { statusCode: 200, body: JSON.stringify({ accepted: accepted.length }), contentType: 'application/json' };
  } catch (error) {
    if (typeof onError === 'function') onError(error);
    // Return 5xx so Meta retries; registration is idempotent if it already committed.
    return { statusCode: 503, body: 'Temporary intake failure', contentType: 'text/plain' };
  }
}
