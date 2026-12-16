import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createImmutableStorageKey } from '../src/core/storage-key.mjs';

const dir = new URL('../supabase/migrations/', import.meta.url);
const names = (await readdir(dir)).filter(name => name.endsWith('.sql')).sort();
const sqlByName = new Map(await Promise.all(names.map(async name => [name, await readFile(new URL(name, dir), 'utf8')])));
const allSql = [...sqlByName.values()].join('\n');
const core = sqlByName.get('20261214090601_phases_59_to_71_rebuilt_ordered.sql');
const platform = sqlByName.get('20261214114119_phase_111_platform_owner_control_plane.sql');

test('Phase 123: all Phase 59–71 tenant telemetry tables are in the RLS enablement loop', () => {
  const tables = ['shipment_identity_aliases','field_provenance_records','extraction_calibration_evaluations','document_security_scans','document_security_scan_events','intake_receipts','job_attempt_history','review_decision_history','operational_exceptions','operational_exception_events','notification_delivery_attempts','notification_reminder_state'];
  for (const table of tables) assert.match(core, new RegExp(`'${table}'`), `${table} missing from tenant RLS loop`);
  assert.match(core, /alter table public\.%I enable row level security/i);
  assert.match(core, /create policy %I on public\.%I for select to authenticated using \(app_private\.is_active_tenant_member\(tenant_id\)\)/i);
});

test('Phase 123: internal tenant telemetry is not exposed through broad member-read policies', () => {
  const restricted = ['field_provenance_records','extraction_calibration_evaluations','document_security_scans','document_security_scan_events','intake_receipts','job_attempt_history','review_decision_history','operational_exception_events','notification_delivery_attempts','notification_reminder_state','shipment_identity_aliases'];
  for (const table of restricted) assert.match(core, new RegExp(`'${table}'`), `${table} missing from restricted-policy loop`);
  assert.match(core, /drop policy if exists %I on public\.%I/i);
  assert.match(core, /field_provenance_audit_read[\s\S]*?has_tenant_permission/i);
  assert.match(core, /document_security_review_read[\s\S]*?has_tenant_permission/i);
  assert.match(core, /intake_receipts_audit_read[\s\S]*?has_tenant_permission/i);
});

test('Phase 123: platform control-plane tables are RLS enabled and inaccessible to browser roles', () => {
  for (const table of ['platform_admin_registry','platform_settings','platform_setting_versions','platform_support_sessions','platform_admin_audit']) {
    assert.match(platform, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
  }
  assert.match(platform, /revoke all on public\.platform_admin_registry,[\s\S]*?from anon, authenticated/i);
  assert.match(platform, /grant select, insert, update, delete on public\.platform_admin_registry,[\s\S]*?to service_role/i);
});

test('Phase 123: all declared file buckets remain private', () => {
  const bucketMigrations = names.map(name => [name, sqlByName.get(name)]).filter(([, sql]) => /insert into storage\.buckets/i.test(sql));
  for (const [name, sql] of bucketMigrations) {
    const bucketRows = [...sql.matchAll(/values\s*\(\s*'([^']+)'\s*,\s*'[^']+'\s*,\s*(true|false)/gi)];
    for (const row of bucketRows) assert.equal(row[2].toLowerCase(), 'false', `${name}: ${row[1]} must not be public`);
  }
  assert.match(allSql, /'prospect-demo-documents'\s*,\s*'prospect-demo-documents'\s*,\s*false/i);
});

test('Phase 123: immutable tenant storage keys cannot be forged with another tenant or path traversal', () => {
  const tenant = '11111111-1111-4111-8111-111111111111';
  const document = '22222222-2222-4222-8222-222222222222';
  const key = createImmutableStorageKey({ tenantId: tenant, documentId: document, versionNumber: 1, sha256Hex: 'a'.repeat(64), extension: 'pdf' });
  assert.equal(key, `${tenant}/${document}/v1/${'a'.repeat(64)}.pdf`);
  assert.throws(() => createImmutableStorageKey({ tenantId: '../other', documentId: document, versionNumber: 1, sha256Hex: 'a'.repeat(64), extension: 'pdf' }));
  assert.throws(() => createImmutableStorageKey({ tenantId: tenant, documentId: document, versionNumber: 1, sha256Hex: 'a'.repeat(64), extension: '../pdf' }));
});
