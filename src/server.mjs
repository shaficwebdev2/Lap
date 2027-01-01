import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createSupabaseAdmin } from './infra/supabase-admin.mjs';
import { handleMetaWebhook } from './http/meta-webhook.mjs';
import { readRawBody } from './http/raw-body.mjs';
import { handleManualUpload } from './http/manual-upload.mjs';
import { handleGmailPubSubWebhook, handleGraphWebhook } from './http/email-webhooks.mjs';
import { handleReviewApi } from './http/review-api.mjs';
import { handleOutputApi } from './http/output-api.mjs';
import { handleReconciliationApi } from './http/reconciliation-api.mjs';
import { handleTenantAdminApi } from './http/tenant-admin-api.mjs';
import { handleIntegrationAdminApi } from './http/integration-admin-api.mjs';
import { handlePlatformIntegrationsApi } from './http/platform-integrations-api.mjs';
import { handleOAuthApi } from './http/oauth-api.mjs';
import { handleNotificationApi } from './http/notification-api.mjs';
import { handlePlatformNotificationApi } from './http/platform-notification-api.mjs';
import { handleCompanyConfigurationApi } from './http/company-configuration-api.mjs';
import { handleFormatOnboardingApi } from './http/format-onboarding-api.mjs';
import { handlePlatformFormatOnboardingApi } from './http/platform-format-onboarding-api.mjs';
import { handlePlatformOutputProfilesApi } from './http/platform-output-profiles-api.mjs';
import { handlePlatformValidationProfilesApi } from './http/platform-validation-profiles-api.mjs';
import { handlePlatformProspectsApi } from './http/platform-prospects-api.mjs';
import { handlePlatformDemoUploadApi } from './http/platform-demo-upload-api.mjs';
import { handlePlatformDemoDocumentsApi } from './http/platform-demo-documents-api.mjs';
import { handlePlatformDemoProcessingApi } from './http/platform-demo-processing-api.mjs';
import { handlePlatformDemoReviewApi } from './http/platform-demo-review-api.mjs';
import { handlePlatformDemoReleaseApi } from './http/platform-demo-release-api.mjs';
import { handlePlatformDemoPurgeApi } from './http/platform-demo-purge-api.mjs';
import { handlePlatformObservabilityApi } from './http/platform-observability-api.mjs';
import { handlePlatformControlApi } from './http/platform-control-api.mjs';
import { isReviewApiPath, isNotificationApiPath } from './http/route-matches.mjs';
import { getStaticSecurityHeaders } from './core/http-security-headers.mjs';

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('INVALID_PORT');

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    if (req.method === 'GET' && url.pathname === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/v1/public-config') {
      if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY === process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY.startsWith('sb_secret_')) {
        res.writeHead(503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ error: 'PUBLIC_AUTH_CONFIGURATION_MISSING' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ supabaseUrl: process.env.SUPABASE_URL, anonKey: process.env.SUPABASE_ANON_KEY }));
      return;
    }
    const staticFiles = {
      '/': ['public/index.html', 'text/html; charset=utf-8'],
      '/index.html': ['public/index.html', 'text/html; charset=utf-8'],
      '/manifest.webmanifest': ['public/manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
      '/sw.js': ['public/sw.js', 'text/javascript; charset=utf-8'],
      '/admin-manifest.webmanifest': ['public/admin-manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
      '/review-manifest.webmanifest': ['public/review-manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
      '/admin-sw.js': ['public/admin-sw.js', 'text/javascript; charset=utf-8'],
      '/review-sw.js': ['public/review-sw.js', 'text/javascript; charset=utf-8'],
      '/admin-pwa.js': ['public/admin-pwa.js', 'text/javascript; charset=utf-8'],
      '/review-pwa.js': ['public/review-pwa.js', 'text/javascript; charset=utf-8'],
      '/offline.html': ['public/offline.html', 'text/html; charset=utf-8'],
      '/home.css': ['public/home.css', 'text/css; charset=utf-8'],
      '/home.js': ['public/home.js', 'text/javascript; charset=utf-8'],
      '/brand-mark.svg': ['public/brand-mark.svg', 'image/svg+xml'],
      '/brand-wordmark.svg': ['public/brand-wordmark.svg', 'image/svg+xml'],
      '/brand/lap-logo.webp': ['public/brand/lap-logo.webp', 'image/webp'],
      '/brand/lap-emblem.webp': ['public/brand/lap-emblem.webp', 'image/webp'],
      '/favicon.ico': ['public/favicon.ico', 'image/x-icon'],
      '/icons/icon-192.png': ['public/icons/icon-192.png', 'image/png'],
      '/icons/icon-512.png': ['public/icons/icon-512.png', 'image/png'],
      '/icons/icon-maskable-512.png': ['public/icons/icon-maskable-512.png', 'image/png'],
      '/icons/apple-touch-icon.png': ['public/icons/apple-touch-icon.png', 'image/png'],
      '/icons/favicon-32.png': ['public/icons/favicon-32.png', 'image/png'],
      '/review': ['public/review.html', 'text/html; charset=utf-8'],
      '/review.js': ['public/review.js', 'text/javascript; charset=utf-8'],
      '/review.css': ['public/review.css', 'text/css; charset=utf-8'],
      '/admin': ['public/admin.html', 'text/html; charset=utf-8'],
      '/admin/errors.js': ['public/admin/errors.js', 'text/javascript; charset=utf-8'],
      '/admin/ui.js': ['public/admin/ui.js', 'text/javascript; charset=utf-8'],
      '/admin/router.js': ['public/admin/router.js', 'text/javascript; charset=utf-8'],
      '/admin.js': ['public/admin.js', 'text/javascript; charset=utf-8'],
      '/admin.css': ['public/admin.css', 'text/css; charset=utf-8'],
    };
    if (req.method === 'GET' && staticFiles[url.pathname]) {
      const [file, contentType] = staticFiles[url.pathname];
      const bytes = await readFile(new URL(`../${file}`, import.meta.url));
      const privateWorkspaceAssets = new Set(['/admin', '/review', '/admin.js', '/review.js']);
      const cacheControl = privateWorkspaceAssets.has(url.pathname) ? 'no-store' : (url.pathname.endsWith('.webmanifest') || url.pathname.endsWith('-sw.js') || url.pathname === '/sw.js' ? 'no-cache' : (url.pathname.startsWith('/icons/') || url.pathname.startsWith('/brand/') || url.pathname === '/favicon.ico' || url.pathname.endsWith('.svg') ? 'public, max-age=86400' : 'no-cache'));
      const workspaceHeader = url.pathname === '/admin' ? 'platform-admin' : url.pathname === '/review' ? 'company-workspace' : null;
      res.writeHead(200, { 'content-type': contentType, 'cache-control': cacheControl, ...getStaticSecurityHeaders(), ...(workspaceHeader ? { 'x-lap-workspace': workspaceHeader } : {}) });
      res.end(bytes);
      return;
    }
    if (/^\/api\/v1\/platform\/demo-workspaces\/[0-9a-f-]{36}\/purge(?:-preview)?$/.test(url.pathname)) {
      const result = await handlePlatformDemoPurgeApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (/^\/api\/v1\/platform\/demo-workspaces\/[0-9a-f-]{36}\/(?:output-profiles|report|lifecycle|convert|release-evidence|release-gate|quota-policy)$/.test(url.pathname) || /^\/api\/v1\/platform\/demo-workspaces\/[0-9a-f-]{36}\/documents\/[0-9a-f-]{36}\/output-preview$/.test(url.pathname) || /^\/api\/v1\/platform\/demo-workspaces\/[0-9a-f-]{36}\/output-previews\/[0-9a-f-]{36}$/.test(url.pathname)) {
      const result = await handlePlatformDemoReleaseApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (/^\/api\/v1\/platform\/demo-workspaces\/[0-9a-f-]{36}\/documents\/[0-9a-f-]{36}\/(?:review|field-decisions)$/.test(url.pathname)) {
      const result = await handlePlatformDemoReviewApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (/^\/api\/v1\/platform\/demo-workspaces\/[0-9a-f-]{36}\/documents\/[0-9a-f-]{36}\/(?:process|processing-status)$/.test(url.pathname)) {
      const result = await handlePlatformDemoProcessingApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if ((/^\/api\/v1\/platform\/demo-workspaces\/[0-9a-f-]{36}\/documents$/.test(url.pathname) && req.method === 'GET') || /^\/api\/v1\/platform\/demo-workspaces\/[0-9a-f-]{36}\/documents\/[0-9a-f-]{36}\/(?:preview|pages)$/.test(url.pathname)) {
      const result = await handlePlatformDemoDocumentsApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (/^\/api\/v1\/platform\/demo-workspaces\/[0-9a-f-]{36}\/documents$/.test(url.pathname) && req.method === 'POST') {
      const result = await handlePlatformDemoUploadApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (url.pathname === '/api/v1/platform/prospects' || /^\/api\/v1\/platform\/(?:prospects\/[0-9a-f-]{36}(?:\/(?:notes|consent|demo-workspaces))?|prospect-consents\/[0-9a-f-]{36}\/withdraw|demo-workspaces\/[0-9a-f-]{36}\/activate)$/.test(url.pathname)) {
      const result = await handlePlatformProspectsApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (/^\/api\/v1\/platform\/tenants\/[0-9a-f-]{36}\/(?:validation-profiles|extraction-calibration)$/.test(url.pathname)) {
      const result = await handlePlatformValidationProfilesApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (/^\/api\/v1\/platform\/tenants\/[0-9a-f-]{36}\/output-profiles(?:\/(?:[0-9a-f-]{36}\/(?:preview|publish)|xsd-bundle|preview-shipments|suggest-xml-mapping))?$/.test(url.pathname)) {
      const result = await handlePlatformOutputProfilesApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (/^\/api\/v1\/platform\/tenants\/[0-9a-f-]{36}\/format-onboarding(?:\/[0-9a-f-]{36}\/samples(?:\/[0-9a-f-]{36}\/(?:download|analyze))?)?$/.test(url.pathname)) {
      const result = await handlePlatformFormatOnboardingApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (/^\/api\/v1\/tenants\/[0-9a-f-]{36}\/format-onboarding(?:\/[0-9a-f-]{36}\/samples)?$/.test(url.pathname)) {
      const result = await handleFormatOnboardingApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (/^\/api\/v1\/tenants\/[0-9a-f-]{36}\/(company-configuration|onboarding\/[a-z_]+)$/.test(url.pathname)) {
      const result = await handleCompanyConfigurationApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (/^\/api\/v1\/platform\/tenants\/[0-9a-f-]{36}\/notification-(?:route|reminder-policy)$/.test(url.pathname)) {
      const result = await handlePlatformNotificationApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (isNotificationApiPath(url.pathname)) {
      const result = await handleNotificationApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (/^\/api\/v1\/platform\/tenants\/[0-9a-f-]{36}\/integrations(?:\/[0-9a-f-]{36})?$/.test(url.pathname) || /^\/api\/v1\/platform\/tenants\/[0-9a-f-]{36}\/integrations\/oauth\/(?:gmail|microsoft_graph)\/start$/.test(url.pathname)) {
      const result = await handlePlatformIntegrationsApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (url.pathname.startsWith('/oauth/callback/') || url.pathname.includes('/integrations/oauth/')) {
      const result = await handleOAuthApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': result.body === null ? 'text/plain' : 'application/json', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', ...(result.headers ?? {}) });
      res.end(result.body === null ? '' : JSON.stringify(result.body));
      return;
    }
    if (url.pathname.includes('/integrations')) {
      const result = await handleIntegrationAdminApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (url.pathname.startsWith('/api/v1/platform/control/')) {
      const result = await handlePlatformControlApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (url.pathname === '/api/v1/platform/audit' || url.pathname === '/api/v1/platform/metrics' || url.pathname === '/api/v1/platform/diagnostics' || url.pathname === '/api/v1/platform/processing') {
      const result = await handlePlatformObservabilityApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (url.pathname === '/api/v1/platform/tenants' || url.pathname === '/api/v1/platform/onboarding' || url.pathname === '/api/v1/me/password-change' || /^\/api\/v1\/platform\/tenants\/[0-9a-f-]{36}\/(?:status|readiness|go-live|customer-acceptance|company-configuration|onboarding\/[a-z_]+)$/.test(url.pathname) || url.pathname === '/api/v1/platform/me' || url.pathname.includes('/members') || url.pathname.includes('/audit')) {
      const result = await handleTenantAdminApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (url.pathname.includes('/reconciliation/')) {
      const result = await handleReconciliationApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (url.pathname.includes('/outputs') || url.pathname.includes('/output-profile')) {
      const result = await handleOutputApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (isReviewApiPath(url.pathname)) {
      const result = await handleReviewApi({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    if (url.pathname === '/webhooks/meta/whatsapp') {
      let rawBody;
      if (req.method === 'POST') rawBody = await readRawBody(req, 2 * 1024 * 1024);
      const adminClient = req.method === 'POST' ? createSupabaseAdmin() : null;
      const result = await handleMetaWebhook({ method: req.method, requestUrl: req.url, headers: req.headers, rawBody, adminClient });
      res.writeHead(result.statusCode, { 'content-type': result.contentType, 'cache-control': 'no-store' });
      res.end(result.body);
      return;
    }
    if (url.pathname === '/webhooks/google/gmail' && req.method === 'POST') {
      const rawBody = await readRawBody(req, 256 * 1024);
      const result = await handleGmailPubSubWebhook({ headers: req.headers, rawBody, adminClient: createSupabaseAdmin() });
      res.writeHead(result.statusCode, { 'content-type': result.contentType, 'cache-control': 'no-store' });
      res.end(result.body);
      return;
    }
    if (url.pathname === '/webhooks/microsoft/graph' && ['GET','POST'].includes(req.method)) {
      const rawBody = req.method === 'POST' ? await readRawBody(req, 2 * 1024 * 1024) : null;
      const result = await handleGraphWebhook({ method: req.method, requestUrl: req.url, rawBody, adminClient: req.method === 'POST' && !url.searchParams.has('validationToken') ? createSupabaseAdmin() : null });
      res.writeHead(result.statusCode, { 'content-type': result.contentType, 'cache-control': 'no-store' });
      res.end(result.body);
      return;
    }
    if (req.method === 'POST' && /^\/api\/v1\/tenants\/[^/]+\/uploads$/.test(url.pathname)) {
      const result = await handleManualUpload({ request: req });
      res.writeHead(result.statusCode, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(result.body));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ error: 'NOT_FOUND' }));
  } catch (error) {
    const tooLarge = error.message === 'REQUEST_BODY_TOO_LARGE' || error.message === 'REQUEST_CONTENT_LENGTH_MISMATCH';
    res.writeHead(tooLarge ? 413 : 500, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ error: tooLarge ? 'PAYLOAD_TOO_LARGE' : 'INTERNAL_ERROR' }));
  }
});

server.listen(port, '0.0.0.0');

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
