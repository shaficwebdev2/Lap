import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [html, css, js, sw, manifest] = await Promise.all([
  read('../public/admin.html'), read('../public/admin.css'), read('../public/admin.js'),
  read('../public/sw.js'), read('../public/manifest.webmanifest')
]);

test('platform admin mobile dock provides four direct destinations and an accessible More drawer', () => {
  for (const page of ['overview', 'companies', 'processing', 'prospects']) {
    assert.match(html, new RegExp(`data-mobile-page="${page}"`));
    assert.match(js, new RegExp(`b\.dataset\.mobilePage===name`));
  }
  assert.match(html, /id="mobile-dock"[^>]*aria-label="Quick platform navigation"/);
  assert.match(html, /id="mobile-more"[^>]*aria-controls="sidebar"[^>]*aria-expanded="false"/);
  assert.match(js, /mobileMore\.addEventListener\('click'/);
  assert.match(js, /mobileMore\.setAttribute\('aria-expanded','true'\)/);
  assert.match(js, /mobileMore\.setAttribute\('aria-expanded','false'\)/);
});

test('all remaining platform admin areas stay reachable through the More drawer', () => {
  for (const page of ['demos', 'integrations', 'outputs', 'reports', 'access', 'audit', 'settings']) {
    assert.match(html, new RegExp(`data-page="${page}"`), `${page} remains in private navigation`);
    assert.match(html, new RegExp(`id="page-${page}"`), `${page} retains its workspace`);
  }
  assert.match(js, /function openSidebar\(/);
  assert.match(js, /e\.key==='Escape'/);
});

test('mobile dock respects safe areas, reserves content space and keeps the drawer scrollable', () => {
  assert.match(css, /\.mobile-dock\{position:fixed/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /\.content\{padding:18px 12px calc\(104px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(css, /\.sidebar\.open\{box-shadow:/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});

test('private admin route remains absent from public PWA shortcuts and shell cache allowlist', () => {
  const data = JSON.parse(manifest);
  assert.ok(!JSON.stringify(data.shortcuts ?? []).includes('/admin'));
  assert.match(sw, /PRIVATE_ROOTS\s*=\s*\[[^\]]*['"]\/admin['"]/);
  assert.doesNotMatch(sw.match(/const SHELL = \[([^\]]*)\]/)?.[1] ?? '', /\/admin/);
});
