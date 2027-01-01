import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');

test('opening a prospect from another platform page activates the Prospect CRM page first', () => {
  assert.match(js, /async function openProspect\(id\)\{if\(state\.page!=='prospects'\)page\('prospects'\);state\.prospectId=id/);
});

test('opening a demo workspace from a prospect activates Demo Centre before revealing its panel', () => {
  assert.match(js, /async function openDemo\(id\)\{\s*if\(state\.page!=='demos'\)page\('demos'\);\s*state\.demoId=id/);
});
