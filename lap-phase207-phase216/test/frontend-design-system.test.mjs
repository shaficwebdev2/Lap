import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const files = ['admin.css','review.css','home.css'];
const css = Object.fromEntries(await Promise.all(files.map(async name => [name, await readFile(new URL(`../public/${name}`, import.meta.url), 'utf8')])));

test('all public and authenticated frontends share the Lap jade design tokens', () => {
  for (const name of files) {
    assert.match(css[name], /--lap-teal:\s*#16877f/i, `${name} has the shared jade accent`);
    assert.match(css[name], /--lap-ease:\s*cubic-bezier/i, `${name} has the shared motion curve`);
  }
});

test('all frontend surfaces provide reduced-motion overrides', () => {
  for (const name of files) assert.match(css[name], /prefers-reduced-motion:\s*reduce[\s\S]*?animation:\s*none\s*!important/i, `${name} respects reduced motion`);
});

test('admin and company workspaces include deliberate page and dialog transitions', () => {
  assert.match(css['admin.css'], /\.page\.active\s*\{[^}]*animation:/);
  assert.match(css['admin.css'], /lap-dialog-enter/);
  assert.match(css['review.css'], /\.company-view:not\(\[hidden\]\)\s*\{[^}]*animation:/);
  assert.match(css['review.css'], /\.app-action-dialog\[open\]/);
});

test('all PWA manifests use the updated Lap browser chrome color', async () => {
  for (const name of ['admin-manifest.webmanifest','review-manifest.webmanifest','manifest.webmanifest']) {
    const manifest = JSON.parse(await readFile(new URL(`../public/${name}`, import.meta.url), 'utf8'));
    assert.equal(manifest.theme_color, '#102b35');
    assert.equal(manifest.background_color, '#f2f7f6');
  }
});
