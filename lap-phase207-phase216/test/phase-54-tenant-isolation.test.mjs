import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const migrationDir = new URL('../supabase/migrations/', import.meta.url);
const migrationNames = (await readdir(migrationDir)).filter(name => name.endsWith('.sql')).sort();
const migrations = new Map(await Promise.all(migrationNames.map(async name => [name, await readFile(new URL(name, migrationDir), 'utf8')])));
const allSql = [...migrations.values()].join('\n');

const tenantReadTables = [
  'tenants','tenant_memberships','membership_roles','integrations','inbound_events','inbound_attachments',
  'documents','document_versions','audit_events','shipments','shipment_revisions',
  'shipment_documents','bills_of_lading','shipment_parties','containers','seals','conflicts',
  'validation_runs','validation_issues','approvals','outputs','document_processing_runs','extracted_fields',
  'field_evidence','shipment_field_decisions','tenant_operational_profiles','tenant_onboarding_steps',
  'tenant_output_profiles','tenant_validation_profiles','shipment_reconciliation_proposals',
  'shipment_reconciliation_proposal_documents','tenant_output_profile_change_requests','tenant_output_profile_preview_runs',
];
const dynamicTenantTables = ['source_messages','shipments','shipment_revisions','shipment_documents','bills_of_lading','shipment_parties','containers','seals','conflicts','validation_runs','validation_issues','approvals','outputs','document_processing_runs','extracted_fields','field_evidence','shipment_field_decisions'];
const serviceOnlyTables = [
  'jobs','outbox','integration_credentials','integration_sync_requests','oauth_authorization_states',
  'platform_memberships','tenant_member_account_actions','tenant_notification_routes',
  'format_onboarding_sessions','format_onboarding_samples',
];

function tablePolicySql(table) {
  return [...migrations.entries()].filter(([, sql]) => new RegExp(`(?:create\\s+policy[\\s\\S]*?on\\s+public\\.${table}\\b|alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security)`, 'i').test(sql));
}

test('Phase 54: every tenant-readable business table has RLS enabled in migrations', () => {
  for (const table of tenantReadTables) {
    const statements = tablePolicySql(table).map(([, sql]) => sql).join('\n');
    const direct = new RegExp(`alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security`, 'i').test(allSql);
    const dynamic = /foreach\s+t\s+in\s+array[\s\S]*?execute\s+format\('alter table public\.%I enable row level security'/i.test(allSql) && new RegExp(`'${table}'`, 'i').test(allSql);
    assert.ok(direct || dynamic, `${table} must enable RLS`);
  }
});

test('Phase 54: tenant-readable policies require active membership or a tenant permission', () => {
  for (const table of tenantReadTables.filter(name => !dynamicTenantTables.includes(name) && name !== 'audit_events' && name !== 'tenant_output_profile_change_requests' && name !== 'tenant_output_profile_preview_runs')) {
    const statements = tablePolicySql(table).map(([, sql]) => sql).join('\n');
    assert.match(statements, new RegExp(`create\\s+policy[\\s\\S]*?on\\s+public\\.${table}\\b[\\s\\S]*?(?:is_active_tenant_member|has_tenant_permission)`, 'i'), `${table} must have a tenant-bound read policy`);
  }
  for (const table of dynamicTenantTables) {
    assert.match(allSql, new RegExp(`'${table}'`, 'i'), `${table} must be included in the tenant policy loop`);
  }
  assert.match(allSql, /execute format\([\s\S]*?create policy %I on public\.%I for select to authenticated using \(app_private\.is_active_tenant_member\(tenant_id\)\)/i);
  assert.match(allSql, /create policy audit_events_company_admin_read[\s\S]*?has_tenant_permission\(auth\.uid\(\),\s*tenant_id,\s*'audit\.read'/i);
  assert.match(allSql, /create policy tenant_output_profile_change_requests_manager_read[\s\S]*?has_tenant_permission/i);
  assert.match(allSql, /create policy tenant_output_profile_preview_manager_read[\s\S]*?has_tenant_permission/i);
});

test('Phase 54: internal queues, credentials and platform-only format samples are RLS-enabled and closed to browser roles', () => {
  for (const table of serviceOnlyTables) {
    const statements = tablePolicySql(table).map(([, sql]) => sql).join('\n');
    assert.match(statements, new RegExp(`alter\\s+table\\s+public\\.${table}\\s+enable\\s+row\\s+level\\s+security`, 'i'), `${table} must enable RLS`);
  }
  assert.match(migrations.get('20261207071118_0006_lock_down_api_privileges.sql'), /create policy jobs_api_deny[\s\S]*?using\s*\(false\)[\s\S]*?with check\s*\(false\)/i);
  assert.match(migrations.get('20261207071118_0006_lock_down_api_privileges.sql'), /create policy outbox_api_deny[\s\S]*?using\s*\(false\)[\s\S]*?with check\s*\(false\)/i);
  const format = migrations.get('20261212094947_phase_41_format_onboarding_foundation.sql');
  assert.match(format, /alter table public\.format_onboarding_samples enable row level security/i);
  assert.match(format, /revoke all on public\.format_onboarding_samples from anon,authenticated/i);
  assert.match(format, /grant all on public\.format_onboarding_samples to service_role/i);
  assert.match(format, /values\('format-samples','format-samples',false/i);
});

test('Phase 54: all business file buckets are private and tenant object keys begin with the tenant UUID', () => {
  assert.match(migrations.get('20261207073047_create_private_shipment_documents_bucket.sql'), /'shipment-documents'[\s\S]*?false/i);
  assert.match(migrations.get('20261208210657_phase_9_output_storage_and_atomic_recording.sql'), /'shipment-outputs'[\s\S]*?false/i);
  assert.match(migrations.get('20261208212310_phase_14_tenant_output_profiles.sql'), /'shipment-schemas'[\s\S]*?false/i);
  assert.match(migrations.get('20261212094947_phase_41_format_onboarding_foundation.sql'), /'format-samples'[\s\S]*?false/i);
  assert.match(allSql, /split_part\(objects\.name,\s*'\/',\s*1\)/i);
});

test('Phase 54: original-document storage has no ordinary authenticated DELETE policy', () => {
  const retention = migrations.get('20261212095159_phase_50_audit_and_storage_retention_guards.sql');
  assert.match(retention, /drop policy if exists "tenant members delete shipment documents" on storage\.objects/i);
  assert.doesNotMatch(retention, /create policy[\s\S]*?for delete[\s\S]*?on storage\.objects/i);
});

test('Phase 54: generated-output reads are tied to tenant-owned output metadata and download permission', () => {
  const output = migrations.get('20261208210657_phase_9_output_storage_and_atomic_recording.sql');
  assert.match(output, /create policy tenant_members_read_generated_shipment_outputs[\s\S]*?exists\s*\([\s\S]*?from public\.outputs o[\s\S]*?o\.storage_object_key\s*=\s*objects\.name[\s\S]*?has_tenant_permission\(auth\.uid\(\),\s*o\.tenant_id,\s*'outputs\.download'/i);
});

test('Phase 54: privileged database functions are explicitly revoked from public and browser roles in migrations', () => {
  const protectedFunctions = [
    'review_approve_shipment','review_record_generated_output_v3','review_create_tenant_member','review_create_tenant_member_v2',
    'platform_create_tenant_with_owner','platform_register_format_onboarding_sample',
    'platform_record_member_account_action_step','platform_claim_member_account_action_recovery',
  ];
  for (const name of protectedFunctions) {
    assert.match(allSql, new RegExp(`revoke all on function public\\.${name}\\([\\s\\S]*?from public,\\s*anon,\\s*authenticated`, 'i'), `${name} must not be callable by browser roles`);
    assert.match(allSql, new RegExp(`grant execute on function public\\.${name}\\([\\s\\S]*?to service_role`, 'i'), `${name} must be service-role-only`);
  }
});

test('Phase 54 fix: permission-based RLS uses auth.uid() and grants only authenticated execution', () => {
  const fix = migrations.get('20261212111735_phase_54_current_user_tenant_permission_rls.sql');
  assert.ok(fix, 'Phase 54 permission-helper migration must exist');
  assert.match(fix, /create or replace function app_private\.current_user_has_tenant_permission\(\s*target_tenant uuid,\s*requested_permission text/i);
  assert.match(fix, /where m\.user_id\s*=\s*\(select auth\.uid\(\)\)/i);
  assert.match(fix, /revoke all on function app_private\.current_user_has_tenant_permission\(uuid, text\)[\s\S]*from public, anon, authenticated/i);
  assert.match(fix, /grant execute on function app_private\.current_user_has_tenant_permission\(uuid, text\)[\s\S]*to authenticated/i);
  assert.doesNotMatch(fix, /actor_user\s+uuid/i);
  assert.match(fix, /create policy audit_events_company_admin_read[\s\S]*?current_user_has_tenant_permission\(tenant_id, 'audit\.read'\)/i);
  assert.match(fix, /create policy tenant_members_read_generated_shipment_outputs[\s\S]*?current_user_has_tenant_permission\(o\.tenant_id, 'outputs\.download'\)/i);
});
