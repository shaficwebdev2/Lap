import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../public/review.html', import.meta.url), 'utf8');
const js = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');

test('manual upload is placed before the intake inbox for a natural intake workflow', () => {
  assert.ok(html.indexOf('id="manual-upload-panel"') < html.indexOf('id="company-inbox-view"'));
  assert.match(html, /id="manual-upload-panel"[\s\S]*?Upload shipment documents/);
});

test('manual upload is available from both the intake inbox and shipment-focused workspaces', () => {
  assert.match(js, /\$\('manual-upload-panel'\)\.hidden=!\(shipmentQueueView\|\|inbox\)/);
  assert.match(js, /const shipmentQueueView=\['shipments','review','missing_information'\]\.includes\(view\)/);
});
