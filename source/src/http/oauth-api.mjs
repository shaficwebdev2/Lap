import { authenticateReviewRequest } from '../services/review-workspace.mjs';
import { isPlatformAdmin } from '../services/platform-admin-access.mjs';
import { beginOAuthAuthorization, completeOAuthCallback, oauthCompletionRedirect } from '../services/oauth-flow.mjs';

const START = /^\/api\/v1\/tenants\/([0-9a-f-]{36})\/integrations\/oauth\/(gmail|microsoft_graph)\/start$/;
const CALLBACK = /^\/oauth\/callback\/(gmail|microsoft_graph)$/;
function response(statusCode, body, headers = {}) { return { statusCode, body, headers }; }
function drain(request) { request.resume?.(); }
function bearer(request) { return /^Bearer\s+(.+)$/i.exec(request.headers.authorization ?? '')?.[1] ?? null; }
function status(code) {
  if (['AUTHENTICATION_REQUIRED','AUTHENTICATION_FAILED'].includes(code)) return 401;
  if (code.includes('PERMISSION') || code === 'TENANT_ACCESS_DENIED') return 403;
  if (code.startsWith('INVALID_') || code.startsWith('OAUTH_CALLBACK_PARAMETERS')) return 400;
  if (code === 'OAUTH_STATE_INVALID_EXPIRED_OR_USED' || code === 'OAUTH_PROVIDER_DENIED') return 400;
  if (code === 'OAUTH_START_RATE_LIMITED') return 429;
  if (code.includes('CONFIGURATION_MISSING') || code.includes('REDIRECT_URI')) return 503;
  return 502;
}
export async function handleOAuthApi({ request, env = process.env, userClientFactory, adminClientFactory, fetchImpl = fetch }) {
  const url = new URL(request.url ?? '/', 'http://localhost');
  let match = START.exec(url.pathname);
  if (request.method === 'POST' && match) {
    const token = bearer(request);
    if (!token) { drain(request); return response(401, { error: 'AUTHENTICATION_REQUIRED' }); }
    const userFactory = userClientFactory ?? (async (t, e) => (await import('../infra/supabase-user.mjs')).createSupabaseUserClient(t, e));
    const adminFactory = adminClientFactory ?? (async (e) => (await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(e));
    try {
      const userClient = await userFactory(token, env);
      const user = await authenticateReviewRequest(userClient, token);
      if (!(await isPlatformAdmin(user.id, env, adminFactory))) return response(403, { error: 'PLATFORM_ADMIN_ACCESS_REQUIRED' }, { 'cache-control': 'no-store' });
      const admin = await adminFactory(env);
      const result = await beginOAuthAuthorization(userClient, admin, { tenantId: match[1], userId: user.id, provider: match[2], env, platformAdminAuthorized: true });
      return response(200, result, { 'cache-control': 'no-store' });
    } catch (error) {
      drain(request);
      const code = error.code ?? error.message ?? 'OAUTH_START_FAILED';
      return response(status(code), { error: String(code).split(':')[0] }, { 'cache-control': 'no-store' });
    }
  }
  match = CALLBACK.exec(url.pathname);
  if (request.method === 'GET' && match) {
    const provider = match[1];
    const adminFactory = adminClientFactory ?? (async (e) => (await import('../infra/supabase-admin.mjs')).createSupabaseAdmin(e));
    let resultStatus = 'failed';
    let reason = 'OAUTH_CALLBACK_FAILED';
    try {
      const admin = await adminFactory(env);
      const result = await completeOAuthCallback(admin, {
        provider, code: url.searchParams.get('code'), state: url.searchParams.get('state'),
        providerError: url.searchParams.get('error'), env, fetchImpl,
      });
      resultStatus = 'connected';
      reason = null;
      return response(303, null, { location: oauthCompletionRedirect(env, { provider, status: resultStatus }), 'cache-control': 'no-store' });
    } catch (error) {
      reason = String(error.code ?? error.message ?? 'OAUTH_CALLBACK_FAILED').split(':')[0];
      try { return response(303, null, { location: oauthCompletionRedirect(env, { provider, status: resultStatus, reason }), 'cache-control': 'no-store' }); }
      catch { return response(status(reason), { error: reason }, { 'cache-control': 'no-store' }); }
    }
  }
  drain(request);
  return response(404, { error: 'NOT_FOUND' });
}
