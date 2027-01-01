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
  assert.match(js, /loadOnboardingPipeline/);
  assert.match(js, /t\.stage==='pending'\|\|t\.stage==='setting_up'/);
  assert.match(js, /data-activate-tenant/);
  assert.match(js, /data-go-live-tenant/);
  assert.match(html, /data-page="onboarding"/);
  assert.match(html, /End-to-end customer journey/);
  assert.match(html, /Separate Go Live milestone/);
  assert.match(html, /Record customer acceptance/);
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

test('Phase 203 pending tenants use the Phase 209 activation and Go Live readiness gates', async () => {
  const migration = await read('supabase/migrations/20261224120000_phase_203_company_onboarding_pending_state.sql');
  const lifecycle = await read('supabase/migrations/20261231130000_phase_209_tenant_activation_and_go_live.sql');
  const api = await read('src/http/tenant-admin-api.mjs');
  assert.match(migration, /values\(trim\(p_name\),p_slug,'pending'\)/);
  assert.match(migration, /platform_create_tenant_with_owner/);
  assert.match(lifecycle, /platform_activate_tenant/);
  assert.match(lifecycle, /platform_mark_tenant_live/);
  assert.match(lifecycle, /published_csv_required',true/);
  assert.match(lifecycle, /asycuda_xml_required',false/);
  assert.match(api, /platform_list_tenant_readiness/);
  assert.match(api, /platform_record_tenant_customer_acceptance/);
});


test('company owner credentials are one-time and force password change before company operations', async () => {
  const html = await read('public/admin.html');
  const reviewHtml = await read('public/review.html');
  const admin = await read('public/admin.js');
  const review = await read('public/review.js');
  assert.doesNotMatch(html, /id="company-password"/);
  assert.match(html, /company-credentials-dialog/);
  assert.match(admin, /temporary_password/);
  assert.match(reviewHtml, /initial-password-dialog/);
  assert.match(review, /api\('\/api\/v1\/me\/password-change'/);
  assert.match(review, /PASSWORD_CHANGE_REQUIRED/);
});


test('company creation uses the six-stage Phase 217 setup journey with Uganda defaults and no password collection', async () => {
  const html = await read('public/admin.html');
  const js = await read('public/admin.js');
  for (const step of ['01','02','03','04','05','06']) assert.ok(html.includes(step), step);
  for (const label of ['Company identity','Operating profile','Administrator','Documents','Intake channel','Review & create']) assert.ok(html.includes(label), label);
  assert.match(html, /id="company-country"[\s\S]*value="UG" selected/);
  assert.match(html, /id="company-currency"[\s\S]*value="UGX" selected/);
  assert.match(html, /name="company-intake" value="manual" checked/);
  assert.match(js, /state\.companyWizardStep!==6/);
  assert.match(js, /intake_method:selectedCompanyIntake\(\)/);
  assert.match(js, /supported_document_types:selectedCompanyDocuments\(\)/);
  assert.match(js, /company-configuration/);
});


test('Demo Centre shows evidence-derived guided stages, readiness and bounded processing status', async()=>{
 const js=await read('public/admin.js');
 const css=await read('public/admin.css');
 assert.match(js,/Guided demo journey/);
 assert.match(js,/processing-status/);
 assert.match(js,/pollDemoProcessing/);
 assert.match(js,/demo-readiness-panel/);
 assert.match(js,/not an end-to-end processing guarantee/);
 assert.match(js,/you can leave this screen and return later/);
 assert.match(css,/demo-flow-steps/);
});


test('Demo results presentation avoids internal JSON and labels workload estimates honestly',async()=>{
 const js=await read('public/admin.js');
 const css=await read('public/admin.css');
 assert.match(js,/async function showDemoResults/);
 assert.match(js,/One sample is not an accuracy measurement/);
 assert.match(js,/not measured savings/);
 assert.match(js,/Print \/ Save as PDF/);
 assert.match(js,/Extracted value/);
 assert.match(js,/Human-reviewed value/);
 assert.match(css,/@media print/);
});

test('Phase 217 company configuration workspace exposes real overview, profile, intake, output, validation and onboarding destinations',async()=>{
 const html=await read('public/admin.html'),js=await read('public/admin.js'),css=await read('public/admin.css');
 for(const tab of ['overview','profile','members','intake','formats','validation','onboarding'])assert.ok(html.includes(`data-company-tab="${tab}"`),tab);
 assert.match(js,/state\.companyTab==='overview'/);
 assert.match(js,/state\.companyTab==='intake'/);
 assert.match(js,/company-configuration/);
 assert.match(js,/platform\/tenants\/\$\{state\.companyId\}\/validation-profiles/);
 assert.match(js,/platform\/tenants\/\$\{state\.companyId\}\/output-profiles/);
 assert.match(css,/company-wizard-layout/);
 assert.match(css,/company-workspace-tabs/);
 assert.match(css,/@media\(max-width:650px\)/);
 assert.match(css,/prefers-reduced-motion:reduce/);
});
