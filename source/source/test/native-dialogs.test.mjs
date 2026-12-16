import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

for (const file of ['public/review.js', 'public/admin.js']) {
  test(`${file} uses accessible in-app dialogs and no native blocking browser dialogs`, async () => {
    const source = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\b(?:window\s*\.\s*)?(?:prompt|confirm|alert)\s*\(/);
    assert.match(source, /function ensureActionDialog\(/);
    assert.match(source, /d\.showModal\(\)/);
    assert.match(source, /aria-labelledby/);
    assert.match(source, /const uiPrompt=/);
    assert.match(source, /const uiConfirm=/);
    assert.match(source, /const uiAlert=/);
  });
}
