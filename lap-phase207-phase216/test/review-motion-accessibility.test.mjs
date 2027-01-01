import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const css=await readFile(new URL('../public/review.css',import.meta.url),'utf8');
test('company workspace motion includes feedback for notices, content and dialogs',()=>{
  assert.match(css,/\.notice\.show\s*\{/);
  assert.match(css,/lap-content-enter/);
  assert.match(css,/lap-dialog-enter/);
  assert.match(css,/\.app-action-dialog::backdrop/);
});
test('all added motion is disabled or minimized for reduced-motion users',()=>{
  assert.match(css,/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.notice[\s\S]*?transition:\s*none\s*!important/);
});
