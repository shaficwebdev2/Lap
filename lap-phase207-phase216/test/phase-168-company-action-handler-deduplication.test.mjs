import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');

test('company table actions are handled by one delegated click listener', () => {
  const matches = js.match(/\$\('companies-table'\)\.addEventListener\('click'/g) ?? [];
  assert.equal(matches.length, 1);
  assert.match(js, /const action=b\.dataset\.companyAction;if\(action==='configure'\)\{openCompany\(t\.id\);return;\}/);
});
