import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');

test('dedicated platform admin app has independent document, stylesheet and script routes', async () => {
  const server = await read('src/server.mjs');
  assert.match(server, /'\/admin': \['public\/admin\.html', 'text\/html; charset=utf-8'\]/);
  assert.match(server, /'\/admin\.js': \['public\/admin\.js', 'text\/javascript; charset=utf-8'\]/);
  assert.match(server, /'\/admin\.css': \['public\/admin\.css', 'text\/css; charset=utf-8'\]/);
});

test('admin app requires Supabase sign-in and server-side platform allowlist authorization', async () => {
  const html = await read('public/admin.html');
  const js = await read('public/admin.js');
  assert.match(html, /id="login-form"/);
  assert.match(js, /auth\/v1\/token\?grant_type=password/);
  assert.match(js, /api\('\/api\/v1\/platform\/control\/me'\)/);
  assert.match(js, /if\(!me\.role\)/);
  assert.doesNotMatch(js, /localStorage|sessionStorage/);
});

test('admin app exposes distinct application modules and settings pages', async () => {
  const html = await read('public/admin.html');
  for (const page of ['overview','companies','prospects','demos','processing','integrations','outputs','reports','access','audit','settings']) {
    assert.match(html, new RegExp(`id="page-${page}"`), page);
    assert.match(html, new RegExp(`data-page="${page}"`), `${page} navigation`);
  }
});

test('platform admin provides a structured onboarding pipeline and full customer journey map', async () => {
  const html = await read('public/admin.html');
  const js = await read('public/admin.js');
  const css = await read('public/admin.css');
  assert.match(html, /id="page-onboarding"/);
  assert.match(html, /id="start-company-onboarding"/);
  assert.match(js, /start-company-onboarding/);
  assert.match(js, /\['pending','setup'\]\.includes\(t\.status\)/);
  assert.match(html, /data-page="onboarding"/);
  assert.match(html, /End-to-end customer journey/);
  for (const id of ['onboarding-setup-count','onboarding-pending-count','onboarding-blocked-count','onboarding-active-count','onboarding-pipeline-list','onboarding-filter']) assert.match(html,new RegExp(`id="${id}"`),id);
  for (const stage of ['company_details','users_and_roles','document_intake','output_formats','sample_validation','customer_acceptance']) assert.ok(js.includes(`${stage}:`),stage);
  assert.match(js, /platform\/tenants\/\$\{state\.companyId\}\/onboarding/);
  assert.match(js, /data-open-onboarding/);
  assert.match(css, /\.onboarding-journey/);
  assert.match(css, /@media\(max-width:780px\)/);
});

test('admin company onboarding and prospect creation call existing platform APIs', async () => {
  const js = await read('public/admin.js');
  assert.match(js, /api\('\/api\/v1\/platform\/tenants',\{method:'POST'/);
  assert.match(js, /result\.tenant\?\.tenant_id/);
  assert.match(js, /api\('\/api\/v1\/platform\/prospects',\{method:'POST'/);
  assert.match(js, /\/api\/v1\/platform\/tenants\/\$\{t\.id\}\/status/);
});

test('admin interface clearly labels operational capabilities that are not yet connected', async () => {
  const html = await read('public/admin.html');
  assert.match(html, /Worker execution is not verified by this console/);
  assert.match(html, /No paid worker is provisioned by this page/);
  assert.match(html, /id="processing-job-counts"/);
  assert.match(html, /malware scanning/);
  assert.match(html, /Aggregated from existing tenant, prospect and demo audit streams/);
  assert.match(html, /Audited platform policy settings/);
  assert.match(html, /Protected infrastructure settings stay server-managed/);
});

test('admin workspaces expose company configuration, onboarding, CRM consent, demo and output workflows', async () => {
  const html = await read('public/admin.html');
  const js = await read('public/admin.js');
  for (const id of ['company-workspace','prospect-workspace','demo-workspace','prospect-consent-dialog','settings-inventory','platform-audit-events','platform-metrics']) assert.match(html, new RegExp(`id="${id}"`));
  for (const endpoint of ['/company-configuration','/format-onboarding','/output-profiles','/consent','/demo-workspaces/','/lifecycle','/api/v1/platform/audit','/api/v1/platform/metrics','/api/v1/platform/diagnostics']) assert.ok(js.includes(endpoint), endpoint);
  assert.match(js, /consent_text_snapshot:\$\('consent-snapshot'\)\.value\.trim\(\)/);
  assert.match(js, /if\(!me\.role\)/);
});

test('platform integrations workspace owns outbound notification route and reminder configuration', async () => {
  const html = await read('public/admin.html');
  const js = await read('public/admin.js');
  for (const id of ['notification-config-panel','notification-integration','notification-recipient','notification-route-enabled','notification-template-name','notification-template-language','notification-reminder-enabled','notification-reminder-interval','notification-reminder-max']) assert.match(html,new RegExp(`id="${id}"`),id);
  assert.ok(js.includes('/api/v1/platform/tenants/${id}/notification-route'));
  assert.ok(js.includes('/api/v1/platform/tenants/${id}/notification-reminder-policy'));
  assert.match(html,/Platform administrators configure and verify each company’s intake channels here/);
});

test('Phase 203 creates new tenants pending and retains the six-checkpoint activation gate', async () => {
  const migration = await read('supabase/migrations/20261224120000_phase_203_company_onboarding_pending_state.sql');
  const api = await read('src/http/tenant-admin-api.mjs');
  assert.match(migration, /values\(trim\(p_name\),p_slug,'pending'\)/);
  assert.match(migration, /platform_create_tenant_with_owner/);
  assert.match(api, /TENANT_ONBOARDING_RELEASE_GATE_INCOMPLETE/);
  assert.match(api, /requiredSteps = \['company_details', 'users_and_roles', 'document_intake', 'output_formats', 'sample_validation', 'customer_acceptance'\]/);
});
