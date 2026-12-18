import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');

test('prospect rows and Manage buttons share one delegated click handler', () => {
  const matches = js.match(/\$\('prospects-table'\)\.addEventListener\('click'/g) ?? [];
  assert.equal(matches.length, 1);
  assert.match(js, /const b=e\.target\.closest\('\[data-open-prospect\]'\);if\(b\)\{openProspect\(b\.dataset\.openProspect\)/);
  assert.match(js, /const row=e\.target\.closest\('tr'\)/);
});

test('output profile company selector has one change handler', () => {
  const matches = js.match(/\$\('output-company'\)\.addEventListener\('change'/g) ?? [];
  assert.equal(matches.length, 1);
});
