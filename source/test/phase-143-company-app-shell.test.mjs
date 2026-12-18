import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('company workspace keeps the existing toolbar and navigation contracts for the app shell', async () => {
  const html = await read('../public/review.html');
  const js = await read('../public/review.js');
  assert.match(html, /id="toolbar-tools"/);
  assert.match(html, /<nav id="company-navigation"[^>]*aria-label="Company workspaces"/);
  assert.match(html, /id="workspace-grid"/);
  assert.match(js, /data-company-view/);
  assert.match(js, /aria-current/);
});

test('desktop company navigation is a persistent rail and content is offset without changing DOM contracts', async () => {
  const css = await read('../public/review.css');
  assert.match(css, /@media\s*\(min-width:\s*1101px\)/);
  assert.match(css, /#company-navigation\s*\{[^}]*position:\s*fixed/s);
  assert.match(css, /#company-navigation\s*\{[^}]*flex-direction:\s*column/s);
  assert.match(css, /#company-navigation\s*~\s*\*\s*\{\s*margin-left:\s*244px/s);
  assert.match(css, /#toolbar-tools\s*\{\s*margin:[^}]*244px/s);
});

test('tablet and phone company navigation remains horizontally reachable with touch-sized controls', async () => {
  const css = await read('../public/review.css');
  assert.match(css, /@media\s*\(min-width:\s*761px\)\s*and\s*\(max-width:\s*1100px\)/);
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /#company-navigation button\s*\{[^}]*min-height:\s*44px/s);
  assert.match(css, /overscroll-behavior/);
});
