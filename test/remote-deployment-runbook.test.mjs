import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);

test('remote deployment runbook matches the eight pending migrations after Phase 58', async () => {
  const runbook = await readFile(new URL('SUPABASE_REMOTE_DEPLOYMENT_RUNBOOK.md', root), 'utf8');
  const migrations = await readdir(new URL('supabase/migrations/', root));
  const pending = [
    '20261212140000_phases_59_to_71_foundations.sql',
    '20261212160000_phases_72_to_77_platform_managed_output_profiles.sql',
    '20261212180000_phases_78_to_84_prospect_demo_foundation.sql',
    '20261212190000_phases_86_87_demo_processing.sql',
    '20261212193000_phases_88_89_demo_review_and_decisions.sql',
    '20261212200000_phases_90_to_99_demo_release_controls.sql',
    '20261214100000_phase_101_review_permission_and_supervisor_role.sql',
    '20261214101000_phase_102_manual_upload_worker_scan_handoff.sql',
  ];
  for (const filename of pending) {
    assert.ok(migrations.includes(filename), `missing pending migration ${filename}`);
    assert.ok(runbook.includes(filename), `runbook omits ${filename}`);
  }
  assert.match(runbook, /through `20261212190251`/);
  assert.match(runbook, /eight migrations/);
  assert.match(runbook, /confirm all eight pending versions/i);
  assert.match(runbook, /Do not use `supabase db reset` against the remote project/);
  assert.match(runbook, /Storage object bytes are not included/);
});

test('post-deployment SQL verification checks every private bucket, including the prospect demo bucket', async () => {
  const sql = await readFile(new URL('supabase/verify_phases_57_99.sql', root), 'utf8');
  for (const bucket of [
    'shipment-documents',
    'shipment-outputs',
    'shipment-schemas',
    'format-samples',
    'prospect-demo-documents',
  ]) assert.ok(sql.includes(`'${bucket}'`), `verification omits ${bucket}`);
  assert.match(sql, /when b\.public then 'FAIL_PUBLIC'/);
  assert.match(sql, /storage_object_inventory/);
  assert.match(sql, /all eight pending migrations/);
});
