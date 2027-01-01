import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');

test('analyst security page uses diagnostics without calling owner-only processing API', () => {
  assert.match(js, /const canInspectProcessing=\['owner','administrator'\]\.includes\(state\.role\)/);
  assert.match(js, /canInspectProcessing\?api\('\/api\/v1\/platform\/processing'\):Promise\.resolve\(null\)/);
  assert.match(js, /Worker heartbeat is restricted to platform owners and administrators/);
  assert.match(js, /if\(me\.role==='analyst'\)\{await loadPlatformMetrics\(\);await loadPlatformAudit\(\);await renderSecurity\(\);\}/);
});
