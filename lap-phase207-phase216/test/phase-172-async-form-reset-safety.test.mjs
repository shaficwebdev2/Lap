import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');

for (const id of ['company-form','prospect-form','admin-create-form','support-session-form']) {
  test(`${id} captures its form before awaiting and resets the captured form`, () => {
    const start = js.indexOf(`$('${id}').addEventListener('submit'`);
    assert.notEqual(start, -1, `${id} submit handler exists`);
    const end = js.indexOf(`\n  $('${id === 'company-form' ? 'company-credentials-dialog' : id === 'prospect-form' ? 'refresh-prospects' : id === 'admin-create-form' ? 'admin-create-dialog' : 'support-session-dialog'}')`, start);
    const handler = js.slice(start, end === -1 ? start + 12000 : end);
    assert.match(handler, /const form=e\.currentTarget/);
    assert.match(handler, /form\.reset\(\)/);
    assert.doesNotMatch(handler, /e\.currentTarget\.reset\(\)/);
  });
}
