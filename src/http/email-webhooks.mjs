import { timingSafeEqual } from 'node:crypto';
import { verifyGooglePubSubBearer } from '../providers/google-pubsub-auth.mjs';
import { registerIntegrationSyncRequest } from '../infra/intake-repository.mjs';
import { resolveIntegrationCredentials } from '../infra/integration-credentials.mjs';

function secureEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a); const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function decodePubSubData(value) {
  if (typeof value !== 'string' || value.length % 4 !== 0 || !/^[A-Za-z0-9_+/-]*={0,2}$/.test(value)) throw new Error('PUBSUB_DATA_INVALID');
  const bytes = Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (!bytes.length || bytes.length > 64 * 1024) throw new Error('PUBSUB_DATA_SIZE_INVALID');
  try { return JSON.parse(bytes.toString('utf8')); } catch { throw new Error('PUBSUB_DATA_JSON_INVALID'); }
}

/** Verify Pub/Sub OIDC, then enqueue a mailbox sync request. No mailbox API work occurs in this webhook. */
export async function handleGmailPubSubWebhook({ headers = {}, rawBody, adminClient, env = process.env, fetchImpl = fetch, verifyPushToken = verifyGooglePubSubBearer, onError }) {
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0 || rawBody.length > 256 * 1024) return { statusCode: 413, body: 'Payload Too Large', contentType: 'text/plain' };
  let push;
  try {
    await verifyPushToken({ authorization: headers.authorization ?? headers.Authorization, audience: env.GMAIL_PUBSUB_AUDIENCE, expectedEmail: env.GMAIL_PUBSUB_SERVICE_ACCOUNT_EMAIL, fetchImpl });
    push = JSON.parse(rawBody.toString('utf8'));
  } catch { return { statusCode: 401, body: 'Unauthorized', contentType: 'text/plain' }; }
  let notification;
  try { notification = decodePubSubData(push?.message?.data); }
  catch { return { statusCode: 400, body: 'Invalid notification', contentType: 'text/plain' }; }
  if (typeof notification.emailAddress !== 'string' || !/^\d+$/.test(String(notification.historyId ?? ''))) return { statusCode: 400, body: 'Invalid notification', contentType: 'text/plain' };
  try {
    const mailbox = notification.emailAddress.trim().toLowerCase();
    const { data: integration, error } = await adminClient.from('integrations').select('id,tenant_id')
      .eq('provider', 'gmail').eq('channel', 'email').eq('external_account_ref', mailbox).eq('status', 'active').maybeSingle();
    if (error || !integration) throw new Error('GMAIL_INTEGRATION_NOT_FOUND');
    await registerIntegrationSyncRequest(adminClient, {
      tenantId: integration.tenant_id, integrationId: integration.id, provider: 'gmail',
      notificationKey: `gmail-history:${notification.historyId}`,
      payload: { historyId: String(notification.historyId), emailAddress: mailbox },
    });
    return { statusCode: 204, body: '', contentType: 'text/plain' };
  } catch (error) {
    if (typeof onError === 'function') onError(error);
    return { statusCode: 503, body: 'Temporary mailbox synchronization failure', contentType: 'text/plain' };
  }
}

/** Graph webhook validates the subscription secret then enqueues message IDs for background processing. */
export async function handleGraphWebhook({ method, requestUrl, rawBody, adminClient, env = process.env, onError }) {
  const url = new URL(requestUrl, 'https://local.invalid');
  const validationToken = url.searchParams.get('validationToken');
  if ((method === 'GET' || method === 'POST') && validationToken) return { statusCode: 200, body: validationToken, contentType: 'text/plain' };
  if (method !== 'POST') return { statusCode: 405, body: 'Method Not Allowed', contentType: 'text/plain' };
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0 || rawBody.length > 2 * 1024 * 1024) return { statusCode: 413, body: 'Payload Too Large', contentType: 'text/plain' };
  let payload;
  try { payload = JSON.parse(rawBody.toString('utf8')); }
  catch { return { statusCode: 400, body: 'Invalid notification', contentType: 'text/plain' }; }
  if (!Array.isArray(payload.value) || payload.value.length > 50) return { statusCode: 400, body: 'Invalid notification', contentType: 'text/plain' };
  try {
    for (const notification of payload.value) {
      if (notification.changeType !== 'created' || !notification.subscriptionId || !notification.clientState || !notification.resourceData?.id) continue;
      const { data: integration, error } = await adminClient.from('integrations').select('id,tenant_id,secret_ref')
        .eq('provider', 'microsoft_graph').eq('channel', 'email').eq('graph_subscription_id', notification.subscriptionId).eq('status', 'active').maybeSingle();
      if (error || !integration) throw new Error('GRAPH_INTEGRATION_NOT_FOUND');
      const credentials = await resolveIntegrationCredentials(adminClient, integration.secret_ref, 'microsoft_graph', integration.tenant_id, env);
      if (!secureEqual(notification.clientState, credentials.clientState)) throw new Error('GRAPH_CLIENT_STATE_INVALID');
      await registerIntegrationSyncRequest(adminClient, {
        tenantId: integration.tenant_id, integrationId: integration.id, provider: 'microsoft_graph',
        notificationKey: `graph-created:${notification.subscriptionId}:${notification.resourceData.id}`,
        payload: { subscriptionId: notification.subscriptionId, messageId: notification.resourceData.id, changeType: 'created' },
      });
    }
    return { statusCode: 202, body: 'Accepted', contentType: 'text/plain' };
  } catch (error) {
    if (typeof onError === 'function') onError(error);
    return { statusCode: 503, body: 'Temporary mailbox notification failure', contentType: 'text/plain' };
  }
}
