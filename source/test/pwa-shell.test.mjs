import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('PWA manifest defines one installable application and required icon sizes', async () => {
  const manifest = JSON.parse(await read('../public/manifest.webmanifest'));
  assert.equal(manifest.name, 'Logistics Automation');
  assert.equal(manifest.start_url, '/?source=pwa');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some(icon => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some(icon => icon.sizes === '512x512'));
});

test('PWA public shell exposes only the company sign-in entry point', async () => {
  const html = await read('../public/index.html');
  assert.match(html, /href="\/review"/);
  assert.doesNotMatch(html, /href="\/admin"/);
  assert.doesNotMatch(html, /platform administration|administrator workspace|admin access/i);
  assert.match(html, /Company workspace/);
  assert.match(html, /rel="manifest"/);
  const server = await read('../src/server.mjs');
  for (const route of ["'/': ['public/index.html'", "'/manifest.webmanifest'", "'/sw.js'", "'/icons/icon-192.png'", "'/icons/icon-512.png'"]) assert.ok(server.includes(route));
});

test('service worker never caches authenticated workspaces, API responses or customer documents', async () => {
  const worker = await read('../public/sw.js');
  assert.match(worker, /url\.pathname\.startsWith\('\/api\/'\)/);
  assert.match(worker, /url\.pathname\.startsWith\('\/review'\)/);
  assert.match(worker, /url\.pathname\.startsWith\('\/admin'\)/);
  assert.match(worker, /Never cache API responses, authenticated workspaces, uploads or customer documents/);
  assert.match(worker, /offline\.html/);
});
