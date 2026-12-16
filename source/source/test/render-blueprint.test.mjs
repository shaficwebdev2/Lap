import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const yaml = await readFile(new URL('../render.yaml', import.meta.url), 'utf8');

test('default Render Blueprint provisions only the low-cost API; paid worker remains gated', () => {
  assert.match(yaml, /type: web[\s\S]*name: logistics-automation-api[\s\S]*runtime: docker[\s\S]*healthCheckPath: \/healthz/);
  assert.doesNotMatch(yaml, /type: worker|logistics-automation-worker|plan: starter|npm run start:worker/);
  assert.match(yaml, /plan: free/);
  assert.match(yaml, /autoDeployTrigger: off/);
  assert.doesNotMatch(yaml, /autoDeploy:/);
});

test('Render Blueprint never commits secret values or uses sync false inside env groups', () => {
  assert.match(yaml, /key: SUPABASE_SERVICE_ROLE_KEY\n\s+sync: false/);
  assert.match(yaml, /key: INTEGRATION_SECRET_ENCRYPTION_KEY\n\s+sync: false/);
  const group = yaml.split('envVarGroups:')[1] ?? '';
  assert.doesNotMatch(group, /sync:\s*false/);
  assert.doesNotMatch(yaml, /SUPABASE_SERVICE_ROLE_KEY\s*\n\s*value:/);
});
