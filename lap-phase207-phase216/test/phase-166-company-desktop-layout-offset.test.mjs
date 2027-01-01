import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../public/review.css', import.meta.url), 'utf8');

test('desktop company content uses one sidebar offset rather than adding a second child offset', () => {
  assert.match(css, /body:has\(#workspace:not\(\[hidden\]\)\) main\{[^}]*margin:20px 22px 48px 278px/);
  assert.match(css, /#toolbar-tools\{margin-left:0\}#company-navigation~\*\{margin-left:0\}/);
  assert.doesNotMatch(css, /#company-navigation~\*\{margin-left:256px\}/);
});
