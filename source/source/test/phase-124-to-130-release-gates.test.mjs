import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('Phase 124: document scanning defaults to required and is not silently bypassed by the worker', async () => {
  const worker = await read('src/worker.mjs');
  const intake = await read('src/services/intake-worker.mjs');
  assert.match(worker, /requireSecurityScan:\s*process\.env\.REQUIRE_DOCUMENT_SECURITY_SCAN\s*!==\s*'false'/);
  assert.match(intake, /if\s*\(requireSecurityScan\s*&&\s*!fileScanner\)\s*throw new Error\('MALWARE_SCANNER_NOT_CONFIGURED'\)/);
});

test('Phase 124: default Render blueprint does not provision a paid worker implicitly', async () => {
  const yaml = await read('render.yaml');
  assert.match(yaml, /paid background worker is intentionally excluded/i);
  assert.match(yaml, /type:\s*web/);
  assert.doesNotMatch(yaml, /type:\s*worker/);
});

test('Phase 125: extraction calibration records held-out results and dataset identity', async () => {
  const evaluator = await read('src/services/evidence-quality.mjs');
  const migration = await read('supabase/migrations/20261214090601_phases_59_to_71_rebuilt_ordered.sql');
  assert.match(evaluator, /heldOut|held_out/);
  assert.match(migration, /dataset_digest\s+text\s+not null/i);
  assert.match(migration, /held_out\s+boolean\s+not null/i);
});

test('Phase 126: XML output remains schema-validated and download-only in V1', async () => {
  const generator = await read('src/output/xml-generator.mjs');
  const validator = await read('src/output/xsd-validator.mjs');
  const api = await read('src/http/output-api.mjs');
  assert.ok(generator.length > 0);
  assert.match(validator, /xmllint|validate/i);
  assert.match(api, /outputs\.download|output_type/);
  assert.doesNotMatch(api, /asycuda.*submit|submit.*asycuda/i);
});

test('Phase 127: workspace regression checks cover required assets, landmarks, keyboard focus and mobile layout', async () => {
  const ui = await read('test/ui-ux-regression.test.mjs');
  assert.match(ui, /static assets referenced/);
  assert.match(ui, /duplicate element IDs/);
  assert.match(ui, /keyboard focus|visible keyboard/i);
  assert.match(ui, /narrow-phone|mobile/i);
});

test('Phase 129: deployment remains explicitly gated and does not auto-deploy an unverified source tree', async () => {
  const yaml = await read('render.yaml');
  const docs = await read('docs/render-deployment.md');
  assert.match(yaml, /autoDeployTrigger:\s*off/);
  assert.match(docs, /backup|migration|scanner/i);
  assert.match(docs, /do not|must not|only after/i);
});
