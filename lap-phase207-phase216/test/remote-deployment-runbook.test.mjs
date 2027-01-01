import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const root = new URL('../', import.meta.url);

test('remote deployment runbook matches the eight applied migration groups through Phase 102', async () => {
  const runbook = await readFile(new URL('SUPABASE_REMOTE_DEPLOYMENT_RUNBOOK.md', root), 'utf8');
  const migrations = await readdir(new URL('supabase/migrations/', root));
  const applied = [
    '20261214090601_phases_59_to_71_rebuilt_ordered.sql',
    '20261214090814_phases_72_to_77_rebuilt_case_expression.sql',
    '20261214090828_phases_78_to_84_prospect_demo_foundation.sql',
    '20261214090834_phases_86_to_87_demo_processing.sql',
    '20261214090841_phases_88_to_89_demo_review.sql',
    '20261214090849_phases_90_to_99_demo_release_controls.sql',
    '20261214090854_phase_101_supervisor_review_permissions.sql',
    '20261214090901_phase_102_manual_upload_scan_handoff.sql',
  ];
  for (const filename of applied) {
    assert.ok(migrations.includes(filename), `missing applied migration ${filename}`);
    assert.ok(runbook.includes(filename.replace('.sql','')), `runbook omits ${filename}`);
  }
  assert.match(runbook, /all eight deployment groups through Phase 102 are applied/i);
  assert.match(runbook, /latest version `20261214090901`/);
  assert.match(runbook, /No database backup was taken before this deployment/);
  assert.match(runbook, /Do not reapply the old filenames/);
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
  assert.match(sql, /all five buckets|storage_object_inventory/);
});
