import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../public/review.html', import.meta.url), 'utf8');
const js = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../public/review.css', import.meta.url), 'utf8');

test('inbox-linked shipment opens the visible shipment workspace before loading its detail', () => {
  assert.match(js, /async function openShipment\(id\)\{const contextVersion=workspaceContextVersion,tenantId=selectedTenant,requestVersion=\+\+shipmentRequestVersion;if\(!tenantId\)return;if\(activeCompanyView==='inbox'\|\|activeCompanyView==='overview'\)await setCompanyView\('shipments'\);/);
  assert.match(js, /data-inbox-shipment/);
});

test('shipment detail provides an explicit return path to the shipment register', () => {
  assert.match(js, /id="shipment-back-register"/);
  assert.match(js, /shipment-back-register.*setCompanyView\('shipments'\)/);
  assert.match(css, /\.shipment-head-actions/);
});

test('company operations retain tenant-scoped queue search, state filter and bounded pagination', () => {
  assert.match(js, /review\/queue\?\$\{params\}/);
  assert.match(js, /params\.set\('state',state\)/);
  assert.match(js, /params\.set\('q',search\)/);
  assert.match(js, /page:String\(queuePage\),page_size:'50'/);
  assert.match(html, /id="queue-filter-apply"/);
});
