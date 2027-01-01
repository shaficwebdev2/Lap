import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const reviewHtml = await readFile(new URL('../public/review.html', import.meta.url), 'utf8');
const reviewJs = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
const reviewCss = await readFile(new URL('../public/review.css', import.meta.url), 'utf8');
const adminHtml = await readFile(new URL('../public/admin.html', import.meta.url), 'utf8');
const adminJs = await readFile(new URL('../public/admin.js', import.meta.url), 'utf8');
const adminCss = await readFile(new URL('../public/admin.css', import.meta.url), 'utf8');

test('company workspace selector and sign-out stay in the persistent app header', () => {
  const header = reviewHtml.match(/<header class="topbar">([\s\S]*?)<\/header>/)?.[1] ?? '';
  const toolbar = reviewHtml.match(/<div id="toolbar-tools"[\s\S]*?<\/div>/)?.[0] ?? '';
  assert.match(header, /id="tenant-select"/);
  assert.match(header, /id="sign-out"/);
  assert.match(header, /id="topbar-workspace-controls"/);
  assert.doesNotMatch(toolbar, /tenant-select|sign-out/);
  assert.match(reviewJs, /\$\('topbar-workspace-controls'\)\.hidden=false/);
  assert.match(reviewJs, /async function signOut\(\)\{workspaceContextVersion\+\+;shipmentRequestVersion\+\+;closeCompanyNavigation\(\);\$\('topbar-workspace-controls'\)\.hidden=true/);
});

test('company navigation drawer locks background scroll and traps keyboard focus', () => {
  assert.match(reviewJs, /companyDrawerOpen/);
  assert.match(reviewJs, /company-drawer-open/);
  assert.match(reviewJs, /if\(event\.key==='Tab'\)/);
  assert.match(reviewJs, /companyNavBackdrop\.addEventListener\('click'/);
  assert.match(reviewCss, /body\.company-drawer-open\{overflow:hidden\}/);
  assert.match(reviewCss, /@media\(max-width:1100px\)[\s\S]*?topbar-workspace-controls/);
});

test('platform mobile navigation has a dismissible backdrop and focus-safe drawer', () => {
  assert.match(adminHtml, /id="admin-nav-backdrop"[^>]*aria-label="Close platform navigation"[^>]*hidden/);
  assert.match(adminJs, /adminNavBackdrop\.addEventListener\('click'/);
  assert.match(adminJs, /sidebar\.inert=mobile/);
  assert.match(adminJs, /if\(e\.key==='Tab'\)/);
  assert.match(adminJs, /admin-drawer-open/);
  assert.match(adminCss, /\.admin-nav-backdrop:not\(\[hidden\]\)/);
  assert.match(adminCss, /body\.admin-drawer-open\{overflow:hidden\}/);
});
