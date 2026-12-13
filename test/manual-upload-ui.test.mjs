import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('company workspace exposes authenticated, bounded, idempotent manual document upload', async () => {
  const html = await readFile(new URL('../public/review.html', import.meta.url), 'utf8');
  const js = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
  assert.match(html, /id="manual-upload-file"/);
  assert.match(html, /id="manual-upload-submit"/);
  assert.match(html, /50 MiB/);
  assert.match(js, /\/uploads`/);
  assert.match(js, /'Idempotency-Key':requestId/);
  assert.match(js, /'X-File-Name':encodeURIComponent\(file\.name\)/);
  assert.match(js, /pendingManualUpload\.file!==file/);
  assert.match(js, /pendingManualUpload\.requestId/);
  assert.match(js, /await loadQueue\(\)/);
});

test('shipment review exposes guarded XML generation without enabling ASYCUDA submission', async () => {
  const js = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
  assert.match(js, /id="generate-xml"/);
  assert.match(js, /outputs\/xml\?message_type=/);
  assert.match(js, /Nothing is submitted to ASYCUDA automatically/);
});
