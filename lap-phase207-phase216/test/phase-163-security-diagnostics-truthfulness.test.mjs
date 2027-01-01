import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../public/admin.html', import.meta.url), 'utf8');
const js = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');

test('platform security page exposes a refresh action for current diagnostics', () => {
  assert.match(html, /id="refresh-security-checks"/);
  assert.match(js, /refresh-security-checks'\)\?\.addEventListener/);
});

test('security status is derived from diagnostics and worker heartbeat rather than static deployment claims', () => {
  assert.match(js, /api\('\/api\/v1\/platform\/diagnostics'\)/);
  assert.match(js, /api\('\/api\/v1\/platform\/processing'\)/);
  assert.match(js, /heartbeat_recent/);
  assert.match(js, /Bucket policies, public-access settings and object lifecycle are not inspected/);
  assert.match(js, /connectivity and clean\/infected scan paths are not verified/);
  assert.doesNotMatch(js, /\['Private storage buckets','Configured; object lifecycle still requires testing','ok'\]/);
  assert.doesNotMatch(js, /\['Background processing worker','Not deployed','warn'\]/);
});
