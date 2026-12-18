import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const read = file => readFile(new URL(file, root), 'utf8');

test('Phase 142 release preflight fails closed when runtime secrets and scanner are absent', () => {
  const result = spawnSync(process.execPath, ['scripts/release-preflight.mjs'], {
    cwd: new URL('../', import.meta.url),
    encoding: 'utf8',
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
  });
  assert.equal(result.status, 2);
  assert.match(result.stdout, /source_configuration/);
  assert.match(result.stdout, /worker_security/);
  assert.match(result.stdout, /package_lock_present/);
  assert.match(result.stderr, /RELEASE PREFLIGHT: BLOCKED/);
  assert.doesNotMatch(`${result.stdout}\n${result.stderr}`, /SUPABASE_SERVICE_ROLE_KEY\s*[:=]\s*[^\s,}]+/);
});

test('Phase 142 preserves safe release defaults for scanner, worker and ASYCUDA submission', async () => {
  const [worker, blueprint, demoWorker, outputApi] = await Promise.all([
    read('src/worker.mjs'), read('render.yaml'), read('src/services/demo-processing-worker.mjs'), read('src/http/platform-demo-release-api.mjs'),
  ]);
  assert.match(worker, /REQUIRE_DOCUMENT_SECURITY_SCAN/);
  assert.match(blueprint, /public API\/review workspace only/);
  assert.doesNotMatch(blueprint, /type:\s*worker/);
  assert.match(demoWorker, /ENABLE_DEMO_PROCESSING\s*===\s*'true'/);
  assert.match(outputApi, /asycuda_submission:false/);
  assert.match(outputApi, /production_writes:false/);
});

test('Phase 142 handoff records live acceptance as unverified rather than production-ready', async () => {
  const report = await read('PHASE142_FINAL_ACCEPTANCE_AND_HANDOFF_2026-12-15.md');
  assert.match(report, /Authenticated browser E2E/);
  assert.match(report, /two independent test companies/);
  assert.match(report, /database backup and Storage-object backup/);
  assert.match(report, /not yet certified for a customer production rollout/);
  assert.match(report, /Migration history warning/);
});
