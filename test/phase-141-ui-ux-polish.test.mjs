import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('company workspace retains its own operational navigation and current-page semantics', async () => {
  const html = await read('../public/review.html');
  const js = await read('../public/review.js');
  assert.match(html, /<nav id="company-navigation"[^>]*aria-label="Company workspaces"/);
  for (const view of ['overview','inbox','shipments','review','missing_information','exceptions','outputs','reports','team','integrations','settings']) {
    assert.match(html, new RegExp(`data-company-view="${view}"`));
  }
  assert.match(js, /b\.setAttribute\('aria-current','page'\)/);
  assert.match(js, /b\.removeAttribute\('aria-current'\)/);
});

test('private platform navigation remains separately labelled and keyboard operable', async () => {
  const html = await read('../public/admin.html');
  const js = await read('../public/admin.js');
  assert.match(html, /<nav id="navigation" aria-label="Platform navigation"/);
  assert.match(html, /id="menu-toggle"[^>]*aria-controls="sidebar"[^>]*aria-expanded="false"/);
  assert.match(js, /aria-expanded/);
  assert.match(js, /Escape/);
});

test('both workspaces define narrow-screen layouts, reduced motion and visible focus', async () => {
  const company = await read('../public/review.css');
  const platform = await read('../public/admin.css');
  for (const css of [company, platform]) {
    assert.match(css, /prefers-reduced-motion:\s*reduce/);
    assert.match(css, /focus-visible/);
    assert.match(css, /max-width:\s*360px/);
    assert.match(css, /min-height:\s*44px/);
    assert.match(css, /overscroll-behavior-x:\s*contain/);
  }
});

test('platform footer no longer advertises the obsolete Phase 103 foundation', async () => {
  const html = await read('../public/admin.html');
  assert.match(html, /Private platform control centre · Responsive workspace/);
  assert.doesNotMatch(html, /Admin interface · Phase 103 foundation/);
  const js = await read('../public/admin.js');
  assert.match(js, /Private platform control centre · Responsive workspace/);
});

test('company and platform interaction dialogs are labelled and use in-app controls', async () => {
  const [company, platform] = await Promise.all([read('../public/review.js'), read('../public/admin.js')]);
  for (const js of [company, platform]) {
    assert.match(js, /aria-labelledby','app-action-dialog-title'/);
    assert.match(js, /aria-describedby','app-action-dialog-message'/);
    assert.match(js, /d\.showModal\(\)/);
    assert.match(js, /d\.addEventListener\('cancel'/);
  }
});
