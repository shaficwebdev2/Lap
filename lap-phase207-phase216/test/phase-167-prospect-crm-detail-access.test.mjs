import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');

test('prospect CRM table exposes an explicit Manage action for every prospect', () => {
  assert.match(js, /<th>Actions<\/th>/);
  assert.match(js, /data-open-prospect="\$\{esc\(p\.id\)\}"/);
});

test('Manage action opens the existing consent, pipeline, notes and demo workflow', () => {
  assert.match(js, /\$\('prospects-table'\)\.addEventListener\('click'/);
  assert.match(js, /openProspect\(b\.dataset\.openProspect\)/);
  assert.match(js, /id="record-prospect-consent"/);
  assert.match(js, /id="create-demo-workspace"/);
});
