import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [adminHtml, adminCss, adminJs, homeCss, reviewCss] = await Promise.all([
  read('../public/admin.html'), read('../public/admin.css'), read('../public/admin.js'),
  read('../public/home.css'), read('../public/review.css')
]);

test('platform-owner mobile navigation exposes its controlled state to assistive technology', () => {
  assert.match(adminHtml, /id="menu-toggle"[^>]*aria-controls="sidebar"[^>]*aria-expanded="false"/);
  assert.match(adminHtml, /data-page="overview" aria-current="page"/);
  assert.match(adminJs, /setAttribute\('aria-current','page'\)/);
  assert.match(adminJs, /function closeSidebar\(/);
  assert.match(adminJs, /function openSidebar\(/);
  assert.match(adminJs, /setAttribute\('aria-expanded','true'\)/);
  assert.match(adminJs, /setAttribute\('aria-expanded','false'\)/);
  assert.match(adminJs, /e\.key==='Escape'/);
  assert.match(adminJs, /matchMedia\('\(max-width: 780px\)'\)/);
});

test('both authenticated workspaces and public entry retain responsive breakpoints', () => {
  assert.match(adminCss, /@media\(max-width:780px\)/);
  assert.match(adminCss, /@media\(max-width:520px\)/);
  assert.match(reviewCss, /@media\(max-width:760px\)/);
  assert.match(reviewCss, /@media\(max-width:420px\)/);
  assert.match(homeCss, /@media\(max-width:640px\)/);
  assert.match(homeCss, /@media\(max-width:360px\)/);
});

test('public entry supports keyboard focus and reduced-motion preferences', () => {
  assert.match(homeCss, /:focus-visible/);
  assert.match(homeCss, /prefers-reduced-motion:\s*reduce/);
});

test('company and platform workspaces preserve visible focus and reduced motion', () => {
  for (const css of [adminCss, reviewCss]) {
    assert.match(css, /:focus-visible/);
    assert.match(css, /prefers-reduced-motion:\s*reduce/);
  }
});
