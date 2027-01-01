import { randomBytes } from 'node:crypto';

const GOOGLE_HOST = 'gmail.googleapis.com';
const GRAPH_HOST = 'graph.microsoft.com';
const GRAPH_RESOURCE = "/me/mailFolders('Inbox')/messages";
const GRAPH_SUBSCRIPTION_MINUTES = 60 * 60;

function fail(code) { const error = new Error(code); error.code = code; throw error; }
function validateGraphNotificationUrl(value) {
  let url;
  try { url = new URL(value); } catch { fail('GRAPH_NOTIFICATION_URL_INVALID'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) fail('GRAPH_NOTIFICATION_URL_MUST_BE_HTTPS');
  return url.toString();
}
async function parseResponse(response, prefix) {
  const length = Number(response.headers?.get?.('content-length') ?? 0);
  if (Number.isFinite(length) && length > 64 * 1024) fail(`${prefix}_RESPONSE_TOO_LARGE`);
  const raw = await response.text();
  if (Buffer.byteLength(raw) > 64 * 1024) fail(`${prefix}_RESPONSE_TOO_LARGE`);
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { fail(`${prefix}_RESPONSE_INVALID`); }
}
async function providerRequest(url, { method = 'POST', accessToken, body, fetchImpl = fetch } = {}, prefix) {
  if (!accessToken) fail(`${prefix}_ACCESS_TOKEN_MISSING`);
  let response;
  try {
    response = await fetchImpl(url, {
      method, redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch { fail(`${prefix}_NETWORK_ERROR`); }
  const result = await parseResponse(response, prefix);
  if (!response.ok) {
    const code = response.status === 404 || response.status === 410 ? `${prefix}_NOT_FOUND` : `${prefix}_REQUEST_FAILED`;
    fail(code);
  }
  return result;
}

export async function createOrRenewGmailWatch({ accessToken, topicName, fetchImpl = fetch }) {
  if (typeof topicName !== 'string' || !/^projects\/[A-Za-z0-9._:-]{1,128}\/topics\/[A-Za-z0-9._:-]{1,128}$/.test(topicName)) fail('GMAIL_PUBSUB_TOPIC_INVALID');
  const result = await providerRequest(`https://${GOOGLE_HOST}/gmail/v1/users/me/watch`, {
    accessToken, fetchImpl, body: { topicName, labelIds: ['INBOX'], labelFilterBehavior: 'INCLUDE' },
  }, 'GMAIL_WATCH');
  if (!/^\d+$/.test(String(result.historyId ?? '')) || !/^\d+$/.test(String(result.expiration ?? ''))) fail('GMAIL_WATCH_RESPONSE_INVALID');
  const expiration = Number(result.expiration);
  if (!Number.isSafeInteger(expiration) || expiration <= Date.now()) fail('GMAIL_WATCH_EXPIRATION_INVALID');
  return { historyId: String(result.historyId), watchExpiresAt: new Date(expiration).toISOString() };
}

export async function createGraphMessageSubscription({ accessToken, notificationUrl, clientState = randomBytes(32).toString('base64url'), now = Date.now(), fetchImpl = fetch }) {
  const endpoint = validateGraphNotificationUrl(notificationUrl);
  if (typeof clientState !== 'string' || clientState.length < 16 || clientState.length > 128) fail('GRAPH_CLIENT_STATE_INVALID');
  const expirationDateTime = new Date(now + GRAPH_SUBSCRIPTION_MINUTES * 60_000).toISOString();
  const result = await providerRequest(`https://${GRAPH_HOST}/v1.0/subscriptions`, {
    accessToken, fetchImpl, body: { changeType: 'created', notificationUrl: endpoint, resource: GRAPH_RESOURCE, expirationDateTime, clientState },
  }, 'GRAPH_SUBSCRIPTION');
  const expiry = Date.parse(result.expirationDateTime ?? '');
  if (typeof result.id !== 'string' || !/^[A-Za-z0-9-]{8,256}$/.test(result.id) || !Number.isFinite(expiry) || expiry <= now + 45 * 60 * 1000 || expiry > now + 7 * 24 * 60 * 60 * 1000) fail('GRAPH_SUBSCRIPTION_RESPONSE_INVALID');
  return { subscriptionId: result.id, expiresAt: new Date(expiry).toISOString(), clientState };
}

export async function renewGraphMessageSubscription({ accessToken, subscriptionId, notificationUrl, now = Date.now(), fetchImpl = fetch }) {
  if (typeof subscriptionId !== 'string' || !/^[A-Za-z0-9-]{8,256}$/.test(subscriptionId)) fail('GRAPH_SUBSCRIPTION_ID_INVALID');
  const endpoint = validateGraphNotificationUrl(notificationUrl);
  const expirationDateTime = new Date(now + GRAPH_SUBSCRIPTION_MINUTES * 60_000).toISOString();
  const result = await providerRequest(`https://${GRAPH_HOST}/v1.0/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    method: 'PATCH', accessToken, fetchImpl, body: { notificationUrl: endpoint, expirationDateTime },
  }, 'GRAPH_SUBSCRIPTION');
  const returnedId = result.id ?? subscriptionId;
  const returnedExpiry = result.expirationDateTime ?? expirationDateTime;
  const expiry = Date.parse(returnedExpiry);
  if (returnedId !== subscriptionId || !Number.isFinite(expiry) || expiry <= now + 45 * 60 * 1000 || expiry > now + 7 * 24 * 60 * 60 * 1000) fail('GRAPH_SUBSCRIPTION_RESPONSE_INVALID');
  return { subscriptionId, expiresAt: new Date(expiry).toISOString() };
}
