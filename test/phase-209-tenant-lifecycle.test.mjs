import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261231130000_phase_209_tenant_activation_and_go_live.sql', import.meta.url), 'utf8');
const api = await readFile(new URL('../src/http/tenant-admin-api.mjs', import.meta.url), 'utf8');
const server = await readFile(new URL('../src/server.mjs', import.meta.url), 'utf8');

test('activation is a separate locked RPC and requires company profile, admin and active intake', () => {
  assert.match(migration, /create or replace function public\.platform_activate_tenant/i);
  assert.match(migration, /from public\.tenant_operational_profiles p[\s\S]*length\(trim\(p\.legal_name\)\)/i);
  assert.match(migration, /from public\.tenant_memberships m[\s\S]*r\.code='company_admin'/i);
  assert.match(migration, /public\.ensure_manual_upload_integration\(p_tenant_id\)/i);
  assert.match(migration, /TENANT_ACTIVATION_READINESS_INCOMPLETE/);
  assert.match(migration, /for update/i);
});

test('Go Live requires a published CSV profile, approved exported shipment and customer acceptance', () => {
  assert.match(migration, /p\.target_system='generic' and p\.message_type='custom'[\s\S]*p\.is_active=true and p\.is_published=true/i);
  assert.match(migration, /o\.output_type='csv'[\s\S]*s\.state='output_generated'/i);
  assert.match(migration, /d\.decision='approved'/i);
  assert.match(migration, /tenant_customer_acceptances/);
  assert.match(migration, /platform_mark_tenant_live/);
  assert.match(migration, /asycuda_xml_required',false/i);
});

test('generic status setter cannot activate a pending tenant around the readiness gate', () => {
  assert.match(migration, /v_previous_status='pending' and p_new_status='active' then raise exception 'TENANT_ACTIVATION_MUST_USE_READINESS_GATE'/i);
});

test('acceptance and lifecycle RPCs are restricted to service role', () => {
  for (const name of ['platform_get_tenant_readiness', 'platform_list_tenant_readiness', 'platform_activate_tenant', 'platform_record_tenant_customer_acceptance', 'platform_mark_tenant_live']) {
    assert.match(migration, new RegExp(`revoke all on function public\\.${name}\\(`, 'i'));
    assert.match(migration, new RegExp(`grant execute on function public\\.${name}\\(`, 'i'));
  }
});

test('platform API exposes readiness, acceptance and Go Live only through platform-admin routes', () => {
  assert.match(api, /\/api\/v1\/platform\/onboarding/);
  assert.match(api, /platform_get_tenant_readiness/);
  assert.match(api, /platform_record_tenant_customer_acceptance/);
  assert.match(api, /platform_mark_tenant_live/);
  assert.match(server, /platform\/onboarding/);
  assert.match(server, /readiness\|go-live\|customer-acceptance/);
});


test('one-time company administrator credentials are generated and enforced server-side', async () => {
  const migration = await readFile(new URL('../supabase/migrations/20261231140000_phase_210_one_time_owner_credentials.sql', import.meta.url), 'utf8');
  const service = await readFile(new URL('../src/services/tenant-onboarding.mjs', import.meta.url), 'utf8');
  const api = await readFile(new URL('../src/http/tenant-admin-api.mjs', import.meta.url), 'utf8');
  const review = await readFile(new URL('../src/services/review-workspace.mjs', import.meta.url), 'utf8');
  assert.match(migration, /must_change_password boolean not null default false/);
  assert.match(migration, /values\(v_tenant\.id,p_owner_user_id,'active',true\)/);
  assert.match(migration, /platform_complete_initial_password_change/);
  assert.match(service, /randomBytes\(24\)\.toString\('base64url'\)/);
  assert.match(api, /temporary_password: temporaryPassword/);
  assert.match(api, /platform_complete_initial_password_change/);
  assert.match(review, /must_change_password === true\) fail\('PASSWORD_CHANGE_REQUIRED'\)/);
  assert.match(migration, /m\.must_change_password=false/);
  assert.match(migration, /app_private\.is_active_tenant_member/);
  assert.match(migration, /platform_set_tenant_intake_preference/);
});


test('consent withdrawal immediately pauses workspaces and cancels queued, retrying and leased jobs', async () => {
  const migration = await readFile(new URL('../supabase/migrations/20261231150000_phase_211_immediate_demo_consent_stop.sql', import.meta.url), 'utf8');
  assert.match(migration, /status='withdrawn'/);
  assert.match(migration, /set status='paused'/);
  assert.match(migration, /status in \('queued','retry_wait','leased'\)/);
  assert.match(migration, /platform_heartbeat_demo_processing_job/);
  assert.match(migration, /c\.status='active'/);
  assert.match(migration, /platform_start_demo_processing_job/);
});

test('prospect consent defaults to fourteen days and exposes immediate withdrawal', async () => {
  const html = await readFile(new URL('../public/admin.html', import.meta.url), 'utf8');
  const js = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');
  assert.match(html, /Consent expiry \(defaults to 14 days\)/);
  assert.match(js, /Date\.now\(\)\+14\*24\*60\*60\*1000/);
  assert.match(js, /data-withdraw-consent/);
  assert.doesNotMatch(js, /\.csv,\.txt/);
});
