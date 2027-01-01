import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../public/review.html', import.meta.url), 'utf8');
const js = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../public/review.css', import.meta.url), 'utf8');

test('company shipment register is a separately controllable workspace region', () => {
  assert.match(html, /id="company-shipment-queue-panel" class="panel queue-panel"/);
  assert.match(js, /\$\('company-shipment-queue-panel'\)\.hidden=!shipmentQueueView/);
});

test('shipment-focused views retain the queue and upload tools', () => {
  assert.match(js, /const shipmentQueueView=\['shipments','review','missing_information'\]\.includes\(view\)/);
  assert.match(js, /\$\('toolbar-tools'\)\.hidden=!shipmentQueueView/);
  assert.match(js, /\$\('manual-upload-panel'\)\.hidden=!\(shipmentQueueView\|\|inbox\)/);
});

test('exceptions, outputs, reports and team use a focused full-width workspace', () => {
  assert.match(js, /const standaloneWorkspaceView=\['exceptions','outputs','reports','team'\]\.includes\(view\)/);
  assert.match(js, /workspace-grid'\)\.classList\.toggle\('workspace-grid-single',standaloneWorkspaceView\)/);
  assert.match(css, /\.workspace-grid\.workspace-grid-single\{grid-template-columns:minmax\(0,1fr\)/);
});
