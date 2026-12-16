import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261212095159_phase_50_audit_and_storage_retention_guards.sql', import.meta.url), 'utf8');

test('Phase 50 limits audit history visibility to company administrators', () => {
  assert.match(migration, /insert into public\.permissions\s*\(code, description\)[\s\S]*?'audit\.read'/i);
  assert.match(migration, /where r\.scope\s*=\s*'tenant'[\s\S]*r\.code\s*=\s*'company_admin'/i);
  assert.match(migration, /drop policy if exists audit_events_member_read on public\.audit_events/i);
  assert.match(migration, /create policy audit_events_company_admin_read[\s\S]*app_private\.has_tenant_permission\(auth\.uid\(\), tenant_id, 'audit\.read'\)/i);
});

test('Phase 50 removes ordinary authenticated deletion of original shipment files', () => {
  assert.match(migration, /drop policy if exists "tenant members delete shipment documents" on storage\.objects/i);
  assert.doesNotMatch(migration, /create policy[\s\S]*?for delete[\s\S]*?storage\.objects/i);
});

test('Phase 50 does not delete business records or audit history', () => {
  assert.doesNotMatch(migration, /\bdelete\s+from\s+public\.(audit_events|shipments|documents|document_versions)\b/i);
  assert.match(migration, /does not delete shipment records, documents, or audit history/i);
});

test('recovered bootstrap migrations no longer contain placeholder-only bodies', async () => {
  const names = [
    '20261207070904_0001_foundation.sql',
    '20261207070918_0002_shipment_intelligence.sql',
    '20261207070927_0003_authorization_seed.sql',
    '20261207070934_0004_intake_outbox_leases.sql',
    '20261207070948_0005_evidence_and_review.sql',
    '20261207071118_0006_lock_down_api_privileges.sql',
    '20261207071224_0007_authorization_helpers.sql',
    '20261207071518_0008_intake_idempotency_constraints.sql',
    '20261207073047_create_private_shipment_documents_bucket.sql',
    '20261207073106_add_tenant_scoped_shipment_storage_policies.sql',
  ];
  for (const name of names) {
    const sql = await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
    assert.ok(sql.length > 500, `${name} must contain an executable migration body`);
    assert.doesNotMatch(sql, /HISTORICAL PLACEHOLDER/i, `${name} must not remain a placeholder`);
  }
});

test('shipment source bucket bootstrap is private and bounded to 50 MiB', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261207073047_create_private_shipment_documents_bucket.sql', import.meta.url), 'utf8');
  assert.match(sql, /'shipment-documents'[\s\S]*?false[\s\S]*?52428800/);
  assert.match(sql, /application\/pdf/);
  assert.match(sql, /image\/png/);
});
