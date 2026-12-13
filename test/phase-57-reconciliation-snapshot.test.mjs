import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = new URL('../supabase/migrations/20261212130000_phase_57_reconciliation_source_snapshots.sql', import.meta.url);

test('Phase 57 migration stores versioned reconciliation source snapshots', async () => {
  const sql = await readFile(migration, 'utf8');
  assert.match(sql, /add column if not exists source_snapshot jsonb not null default '\{\}'::jsonb/i);
  assert.match(sql, /source_snapshot,created_by/i);
  assert.match(sql, /reconciliation_source_snapshot_is_current/i);
});

test('Phase 57 acceptance checks latest document and extraction state inside the transaction', async () => {
  const sql = await readFile(migration, 'utf8');
  assert.match(sql, /for update/i);
  assert.match(sql, /order by r\.run_number desc limit 1/i);
  assert.match(sql, /document_version_id/i);
  assert.match(sql, /from public\.extracted_fields/i);
  assert.match(sql, /from public\.field_evidence/i);
  assert.match(sql, /RECONCILIATION_SOURCE_SNAPSHOT_STALE/);
  assert.match(sql, /exception when others then return false/i);
});

test('Phase 57 does not grant the snapshot verifier to end-user roles', async () => {
  const sql = await readFile(migration, 'utf8');
  assert.match(sql, /revoke all on function app_private\.reconciliation_source_snapshot_is_current\(uuid,jsonb,uuid\[\]\) from public,anon,authenticated/i);
  assert.match(sql, /grant execute on function app_private\.reconciliation_source_snapshot_is_current\(uuid,jsonb,uuid\[\]\) to service_role/i);
});

test('Phase 57 serializes document-version changes and new processing attempts against acceptance', async () => {
  const sql = await readFile(migration, 'utf8');
  assert.match(sql, /before update of current_version on public\.documents/i);
  assert.match(sql, /before insert on public\.document_processing_runs/i);
  assert.match(sql, /pg_advisory_xact_lock/i);
  assert.match(sql, /for update/i);
});

test('Phase 57 prevents later mutation of the stored source snapshot', async () => {
  const sql = await readFile(migration, 'utf8');
  assert.match(sql, /before update of source_snapshot on public\.shipment_reconciliation_proposals/i);
  assert.match(sql, /RECONCILIATION_SOURCE_SNAPSHOT_IMMUTABLE/);
});
