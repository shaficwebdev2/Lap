import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../public/review.html', import.meta.url), 'utf8');
const js = await readFile(new URL('../public/review.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../public/review.css', import.meta.url), 'utf8');

test('company workspace exposes an accessible hamburger and controlled navigation drawer', () => {
  assert.match(html, /id="company-menu-toggle"[^>]*aria-controls="company-navigation"[^>]*aria-expanded="false"/);
  assert.match(html, /id="company-nav-backdrop"[^>]*aria-label="Close company navigation"[^>]*hidden/);
  assert.match(html, /id="company-navigation"[^>]*aria-label="Company workspaces"/);
});

test('company navigation drawer supports open, close, backdrop, Escape and focus restoration', () => {
  assert.match(js, /function openCompanyNavigation\(\)/);
  assert.match(js, /function closeCompanyNavigation\(\{restoreFocus=false\}=\{\}\)/);
  assert.match(js, /companyNavBackdrop\.addEventListener\('click'/);
  assert.match(js, /event\.key==='Escape'.*closeCompanyNavigation/s);
  assert.match(js, /companyNavigation\.addEventListener\('click'/);
});

test('company navigation becomes a slide-in drawer at tablet and phone widths', () => {
  assert.match(css, /@media\(max-width:1100px\)/);
  assert.match(css, /#company-navigation\.is-open\{transform:translateX\(0\)/);
  assert.match(css, /\.company-nav-backdrop:not\(\[hidden\]\)/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});
