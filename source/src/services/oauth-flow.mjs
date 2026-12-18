import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { isUUID } from '../core/validation.mjs';
import { requireTenantPermission } from './review-workspace.mjs';
import { saveIntegrationCredentials } from '../infra/integration-credentials.mjs';
import { createOrRenewGmailWatch, createGraphMessageSubscription } from '../providers/email-subscriptions.mjs';

const PROVIDERS = new Set(['gmail', 'microsoft_graph']);
const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_RESPONSE_BYTES = 64 * 1024;

function fail(code) { const error = new Error(code); error.code = code; throw error; }
function keyFromEnv(env) {
  const value = env.INTEGRATION_SECRET_ENCRYPTION_KEY;
  if (!value) fail('INTEGRATION_ENCRYPTION_KEY_MISSING');
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, '')) fail('INTEGRATION_ENCRYPTION_KEY_INVALID');
  return key;
}
function redirectUri(provider, env) {
  const configured = provider === 'gmail' ? env.GMAIL_OAUTH_REDIRECT_URI : env.MICROSOFT_OAUTH_REDIRECT_URI;
  const base = env.PUBLIC_APP_URL;
  const value = configured || (base ? `${base.replace(/\/$/, '')}/oauth/callback/${provider}` : '');
  let url;
  try { url = new URL(value); } catch { fail('OAUTH_REDIRECT_URI_MISSING_OR_INVALID'); }
  if (url.protocol !== 'https:' && !(env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(url.hostname))) fail('OAUTH_REDIRECT_URI_MUST_USE_HTTPS');
  if (url.username || url.password || url.hash) fail('OAUTH_REDIRECT_URI_INVALID');
  return url.toString();
}
function encryptVerifier(verifier, stateId, env) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFromEnv(env), nonce);
  cipher.setAAD(Buffer.from(`logistics-oauth-state:${stateId}:v1`));
  const ciphertext = Buffer.concat([cipher.update(verifier, 'utf8'), cipher.final()]);
  return { pkce_verifier_ciphertext: ciphertext.toString('base64'), pkce_verifier_nonce: nonce.toString('base64'), pkce_verifier_auth_tag: cipher.getAuthTag().toString('base64'), key_version: 1 };
}
function decryptVerifier(row, env) {
  try {
    if (row.key_version !== 1) throw new Error('version');
    const nonce = Buffer.from(row.pkce_verifier_nonce, 'base64');
    const tag = Buffer.from(row.pkce_verifier_auth_tag, 'base64');
    const ciphertext = Buffer.from(row.pkce_verifier_ciphertext, 'base64');
    if (nonce.length !== 12 || tag.length !== 16 || ciphertext.length < 32 || ciphertext.length > 256) throw new Error('envelope');
    const decipher = createDecipheriv('aes-256-gcm', keyFromEnv(env), nonce);
    decipher.setAAD(Buffer.from(`logistics-oauth-state:${row.id}:v1`));
    decipher.setAuthTag(tag);
    const verifier = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw new Error('verifier');
    return verifier;
  } catch { fail('OAUTH_PKCE_STATE_DECRYPTION_FAILED'); }
}
async function boundedJson(response) {
  const length = Number(response.headers?.get?.('content-length') ?? 0);
  if (Number.isFinite(length) && length > MAX_RESPONSE_BYTES) fail('OAUTH_PROVIDER_RESPONSE_TOO_LARGE');
  const body = await response.text();
  if (Buffer.byteLength(body) > MAX_RESPONSE_BYTES) fail('OAUTH_PROVIDER_RESPONSE_TOO_LARGE');
  let value;
  try { value = JSON.parse(body); } catch { fail('OAUTH_PROVIDER_RESPONSE_INVALID'); }
  return value;
}
async function requestJson(url, options, fetchImpl, prefix) {
  let response;
  try { response = await fetchImpl(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(12_000) }); }
  catch { fail(`${prefix}_NETWORK_ERROR`); }
  const body = await boundedJson(response);
  if (!response.ok) {
    if (['invalid_grant', 'invalid_client', 'unauthorized_client', 'access_denied'].includes(body.error)) fail('OAUTH_PROVIDER_AUTHORIZATION_FAILED');
    fail(`${prefix}_REQUEST_FAILED`);
  }
  return body;
}
function providerConfig(provider, env, callbackRedirect) {
  if (provider === 'gmail') {
    const clientId = env.GMAIL_OAUTH_CLIENT_ID ?? env.GOOGLE_OAUTH_CLIENT_ID;
    const clientSecret = env.GMAIL_OAUTH_CLIENT_SECRET ?? env.GOOGLE_OAUTH_CLIENT_SECRET;
    if (!clientId || !clientSecret) fail('GMAIL_OAUTH_CLIENT_CONFIGURATION_MISSING');
    return {
      clientId, clientSecret, redirectUri: callbackRedirect,
      authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenEndpoint: 'https://oauth2.googleapis.com/token',
      scopes: ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.send'],
    };
  }
  const clientId = env.MICROSOFT_OAUTH_CLIENT_ID;
  const clientSecret = env.MICROSOFT_OAUTH_CLIENT_SECRET;
  const tenant = String(env.MICROSOFT_OAUTH_TENANT_ID ?? 'common');
  if (!clientId || !clientSecret) fail('MICROSOFT_OAUTH_CLIENT_CONFIGURATION_MISSING');
  if (!/^[A-Za-z0-9.-]{1,128}$/.test(tenant)) fail('MICROSOFT_OAUTH_TENANT_INVALID');
  return {
    clientId, clientSecret, redirectUri: callbackRedirect,
    authorizationEndpoint: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize`,
    tokenEndpoint: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
    scopes: ['openid', 'profile', 'email', 'offline_access', 'https://graph.microsoft.com/Mail.Read', 'https://graph.microsoft.com/Mail.Send'],
  };
}

export async function beginOAuthAuthorization(userClient, adminClient, { tenantId, userId, provider, env = process.env, now = Date.now(), platformAdminAuthorized = false }) {
  if (!isUUID(tenantId) || !isUUID(userId) || !PROVIDERS.has(provider)) fail('OAUTH_PROVIDER_OR_TENANT_INVALID');
  if (!platformAdminAuthorized) await requireTenantPermission(userClient, { tenantId, userId, permission: 'integrations.manage' });
  const redirect = redirectUri(provider, env);
  const config = providerConfig(provider, env, redirect);
  if (provider === 'gmail' && (!env.GMAIL_PUBSUB_TOPIC || !env.GMAIL_PUBSUB_AUDIENCE || !env.GMAIL_PUBSUB_SERVICE_ACCOUNT_EMAIL)) fail('GMAIL_PUBSUB_WEBHOOK_CONFIGURATION_MISSING');
  if (provider === 'microsoft_graph') {
    if (!env.MICROSOFT_GRAPH_NOTIFICATION_URL) fail('GRAPH_NOTIFICATION_URL_MISSING');
    let notificationUrl; try { notificationUrl = new URL(env.MICROSOFT_GRAPH_NOTIFICATION_URL); } catch { fail('GRAPH_NOTIFICATION_URL_INVALID'); }
    if (notificationUrl.protocol !== 'https:' || notificationUrl.username || notificationUrl.password || notificationUrl.hash) fail('GRAPH_NOTIFICATION_URL_MUST_BE_HTTPS');
  }
  const { data: recentStates, error: rateLimitError } = await adminClient.from('oauth_authorization_states')
    .select('id').eq('tenant_id', tenantId).eq('actor_user_id', userId).eq('provider', provider)
    .is('consumed_at', null).gt('created_at', new Date(now - 10 * 60 * 1000).toISOString()).limit(5);
  if (rateLimitError) fail('OAUTH_STATE_RATE_LIMIT_CHECK_FAILED');
  if ((recentStates ?? []).length >= 5) fail('OAUTH_START_RATE_LIMITED');
  const state = randomBytes(32).toString('base64url');
  const stateId = randomUUID();
  const stateHash = createHash('sha256').update(state).digest('hex');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const { data: inserted, error } = await adminClient.from('oauth_authorization_states').insert({
    id: stateId, tenant_id: tenantId, actor_user_id: userId, provider, state_hash: stateHash,
    ...encryptVerifier(verifier, stateId, env), redirect_uri: redirect,
    expires_at: new Date(now + STATE_TTL_MS).toISOString(),
  }).select('id').maybeSingle();
  if (error || !inserted?.id) fail('OAUTH_STATE_CREATE_FAILED');
  const url = new URL(config.authorizationEndpoint);
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', config.scopes.join(' '));
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (provider === 'gmail') {
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('include_granted_scopes', 'true');
  } else url.searchParams.set('prompt', 'select_account');
  return { authorization_url: url.toString(), provider, expires_in_seconds: STATE_TTL_MS / 1000 };
}

async function fetchAccountIdentity(provider, accessToken, fetchImpl) {
  const url = provider === 'gmail'
    ? 'https://openidconnect.googleapis.com/v1/userinfo'
    : 'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName';
  const profile = await requestJson(url, { method: 'GET', headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' } }, fetchImpl, 'OAUTH_PROFILE');
  const email = provider === 'gmail' ? profile.email : (profile.mail || profile.userPrincipalName);
  if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || (provider === 'gmail' && profile.email_verified !== true)) fail('OAUTH_ACCOUNT_EMAIL_UNVERIFIED');
  return email.trim().toLowerCase();
}

export async function completeOAuthCallback(adminClient, { provider, code, state, providerError = null, env = process.env, fetchImpl = fetch, now = Date.now() }) {
  if (!PROVIDERS.has(provider) || (!providerError && (typeof code !== 'string' || code.length < 1 || code.length > 4096)) || typeof state !== 'string' || state.length < 32 || state.length > 256) fail('OAUTH_CALLBACK_PARAMETERS_INVALID');
  const stateHash = createHash('sha256').update(state).digest('hex');
  const { data: row, error: consumeError } = await adminClient.rpc('consume_oauth_authorization_state', { p_provider: provider, p_state_hash: stateHash });
  if (consumeError || !row?.id || !row.tenant_id || !row.actor_user_id) fail('OAUTH_STATE_INVALID_EXPIRED_OR_USED');
  if (providerError) fail('OAUTH_PROVIDER_DENIED');
  const verifier = decryptVerifier(row, env);
  const config = providerConfig(provider, env, row.redirect_uri);
  const token = await requestJson(config.tokenEndpoint, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, grant_type: 'authorization_code', code, redirect_uri: row.redirect_uri, code_verifier: verifier }),
  }, fetchImpl, 'OAUTH_TOKEN');
  if (typeof token.access_token !== 'string' || !token.access_token || typeof token.refresh_token !== 'string' || !token.refresh_token) fail('OAUTH_REFRESH_TOKEN_NOT_GRANTED');
  const expiresIn = Number(token.expires_in);
  if (!Number.isFinite(expiresIn) || expiresIn < 60 || expiresIn > 90 * 86400) fail('OAUTH_TOKEN_EXPIRY_INVALID');
  const accountEmail = await fetchAccountIdentity(provider, token.access_token, fetchImpl);
  const externalAccountRef = accountEmail;
  const { data: reservation, error: reserveError } = await adminClient.rpc('oauth_reserve_integration', {
    p_tenant_id: row.tenant_id, p_actor_user_id: row.actor_user_id, p_provider: provider, p_external_account_ref: externalAccountRef,
  });
  if (reserveError || !reservation?.integration_id) fail('OAUTH_INTEGRATION_RESERVATION_FAILED');
  const integrationId = reservation.integration_id;
  const credentials = {
    accessToken: token.access_token, refreshToken: token.refresh_token,
    expiresAt: new Date(now + expiresIn * 1000 - 30_000).toISOString(),
    scope: typeof token.scope === 'string' ? token.scope : config.scopes.join(' '),
    accountEmail, tokenType: token.token_type ?? 'Bearer',
    tenantId: provider === 'microsoft_graph' ? (env.MICROSOFT_OAUTH_TENANT_ID ?? 'common') : undefined,
    lastOAuthConnectedAt: new Date(now).toISOString(),
  };
  let pushSubscription;
  if (provider === 'gmail') {
    if (!env.GMAIL_PUBSUB_TOPIC || !env.GMAIL_PUBSUB_AUDIENCE || !env.GMAIL_PUBSUB_SERVICE_ACCOUNT_EMAIL) fail('GMAIL_PUBSUB_WEBHOOK_CONFIGURATION_MISSING');
    const watch = await createOrRenewGmailWatch({ accessToken: credentials.accessToken, topicName: env.GMAIL_PUBSUB_TOPIC, fetchImpl });
    credentials.historyId = watch.historyId;
    credentials.gmailWatchExpiresAt = watch.watchExpiresAt;
    pushSubscription = { type: 'gmail_watch', expires_at: watch.watchExpiresAt };
  } else {
    if (!env.MICROSOFT_GRAPH_NOTIFICATION_URL) fail('GRAPH_NOTIFICATION_URL_MISSING');
    const subscription = await createGraphMessageSubscription({ accessToken: credentials.accessToken, notificationUrl: env.MICROSOFT_GRAPH_NOTIFICATION_URL, now, fetchImpl });
    credentials.clientState = subscription.clientState;
    const { error: subscriptionSaveError } = await adminClient.from('integrations').update({ graph_subscription_id: subscription.subscriptionId, graph_subscription_expires_at: subscription.expiresAt }).eq('tenant_id', row.tenant_id).eq('id', integrationId);
    if (subscriptionSaveError) fail('GRAPH_SUBSCRIPTION_PERSIST_FAILED');
    pushSubscription = { type: 'microsoft_graph_subscription', expires_at: subscription.expiresAt };
  }
  await saveIntegrationCredentials(adminClient, { tenantId: row.tenant_id, integrationId, credentials, env });
  const { data: activated, error: activateError } = await adminClient.rpc('oauth_activate_integration', {
    p_tenant_id: row.tenant_id, p_integration_id: integrationId, p_actor_user_id: row.actor_user_id,
  });
  if (activateError || activated !== true) fail('OAUTH_INTEGRATION_ACTIVATION_FAILED');
  return { tenant_id: row.tenant_id, integration_id: integrationId, provider, account_email: accountEmail, status: 'active', push_subscription: pushSubscription };
}

export function oauthCompletionRedirect(env, { provider, status, reason = null }) {
  const base = env.PUBLIC_APP_URL;
  let url;
  try { url = new URL(base); } catch { fail('PUBLIC_APP_URL_INVALID'); }
  if (url.protocol !== 'https:' && !(env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(url.hostname))) fail('PUBLIC_APP_URL_MUST_USE_HTTPS');
  url.pathname = '/admin';
  url.search = '';
  url.searchParams.set('oauth', status);
  url.searchParams.set('provider', provider);
  if (reason) url.searchParams.set('reason', String(reason).slice(0, 80));
  return url.toString();
}
