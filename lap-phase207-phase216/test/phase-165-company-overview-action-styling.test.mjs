import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../public/review.css', import.meta.url), 'utf8');

test('company dashboard quick-access actions have a dedicated non-primary button class', () => {
  for (const destination of ['inbox','review','missing_information','exceptions']) {
    assert.match(js, new RegExp(`class="overview-shortcut" type="button" data-overview-view="${destination}"`));
  }
});

test('global primary-button styling does not override text links or dashboard shortcut surfaces', () => {
  assert.match(css, /:not\(\.overview-link\):not\(\.text-action\):not\(\.overview-shortcut\)/);
  assert.match(css, /\.overview-link,\.text-action\{[^}]*background:transparent/);
  assert.match(css, /\.overview-shortcuts>button\{[^}]*background:#fbfcfe;color:#26496f/);
  assert.match(css, /\.overview-link span\{display:inline/);
});
