import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../public/admin.html', import.meta.url), 'utf8');
const js = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');

test('platform usage reports expose a refreshable, timestamped live snapshot and CSV export', () => {
  assert.match(html, /id="refresh-platform-metrics"/);
  assert.match(html, /id="export-platform-metrics"/);
  assert.match(html, /id="platform-metrics-generated"/);
  assert.match(js, /state\.platformMetrics=d/);
  assert.match(js, /lap-platform-usage-/);
  assert.match(js, /live database exact counts/i);
});

test('processing console exports persisted queue and receipt state without claiming worker health', () => {
  assert.match(html, /id="export-processing-csv"/);
  assert.match(js, /state\.processingSnapshot=d/);
  assert.match(js, /lap-processing-snapshot-/);
  assert.match(js, /not_verified_by_api_process|worker\?\.status/);
  assert.match(html, /Worker execution is not verified by this console/);
});

test('CSV export escapes quotes and builds downloads without exposing server credentials', () => {
  assert.match(js, /replaceAll\('\"','\"\"'\)/);
  assert.match(js, /new Blob\(\['\\ufeff',csv\]/);
  assert.doesNotMatch(js, /SUPABASE_SERVICE_ROLE_KEY\s*[:=]\s*['\"][^'\"]+['\"]/);
});
