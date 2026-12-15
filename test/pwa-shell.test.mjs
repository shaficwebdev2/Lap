import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('PWA manifest defines one installable application and required icon sizes', async () => {
  const manifest = JSON.parse(await read('../public/manifest.webmanifest'));
  assert.equal(manifest.name, 'Lap Logistics Operations');
  assert.equal(manifest.short_name, 'Lap');
  assert.equal(manifest.theme_color, '#102b55');
  assert.equal(manifest.start_url, '/?source=pwa');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.some(icon => icon.sizes === '192x192'));
  assert.ok(manifest.icons.some(icon => icon.sizes === '512x512' && icon.purpose === 'any'));
  assert.ok(manifest.icons.some(icon => icon.sizes === '512x512' && icon.purpose === 'maskable'));
});

test('PWA public shell exposes only the company sign-in entry point', async () => {
  const html = await read('../public/index.html');
  assert.match(html, /href="\/review"/);
  assert.doesNotMatch(html, /href="\/admin"/);
  assert.doesNotMatch(html, /platform administration|administrator workspace|admin access/i);
  assert.match(html, /Company workspace/);
  assert.match(html, /rel="manifest"/);
  const server = await read('../src/server.mjs');
  for (const route of ["'/': ['public/index.html'", "'/manifest.webmanifest'", "'/sw.js'", "'/icons/icon-192.png'", "'/icons/icon-512.png'", "'/icons/icon-maskable-512.png'"])  assert.ok(server.includes(route));
});

test('service worker never caches authenticated workspaces, API responses or customer documents', async () => {
  const worker = await read('../public/sw.js');
  assert.match(worker, /PRIVATE_ROOTS = \[.*'\/api'.*'\/review'.*'\/admin'/);
  assert.match(worker, /isPrivatePath\(url\.pathname\)/);
  assert.match(worker, /network-only/);
  assert.match(worker, /offline\.html/);
});


test('Lap brand assets and workspace identity are consistent across public and private surfaces', async () => {
  const mark = await read('../public/brand-mark.svg');
  const wordmark = await read('../public/brand-wordmark.svg');
  const landing = await read('../public/index.html');
  const review = await read('../public/review.html');
  const admin = await read('../public/admin.html');
  assert.match(mark, /<title id="title">Lap<\/title>/);
  assert.match(wordmark, /<title id="title">Lap<\/title>/);
  assert.match(landing, /<title>Lap \| Logistics Operations<\/title>/);
  assert.match(landing, /alt="Lap logistics operations"/);
  assert.match(review, /LAP WORKSPACE/);
  assert.match(review, /src="\/brand-mark\.svg"/);
  assert.match(admin, /LAP · PRIVATE CONTROL PLANE/);
  assert.match(admin, /Private Lap platform administration/);
  assert.doesNotMatch(landing, /Logistics Automation/);
});

test('Lap design tokens are present across company, landing and private admin interfaces', async () => {
  for (const file of ['../public/home.css', '../public/review.css', '../public/admin.css']) {
    const css = await read(file);
    for (const token of ['--lap-navy', '--lap-blue', '--lap-gold', '--lap-canvas', '--lap-line', '--lap-radius-md']) {
      assert.ok(css.includes(token), `${file} is missing ${token}`);
    }
    assert.match(css, /:focus-visible/);
  }
  const icon192 = await readFile(new URL('../public/icons/icon-192.png', import.meta.url));
  const icon512 = await readFile(new URL('../public/icons/icon-512.png', import.meta.url));
  assert.equal(icon192.readUInt32BE(16), 192);
  assert.equal(icon192.readUInt32BE(20), 192);
  assert.equal(icon512.readUInt32BE(16), 512);
  assert.equal(icon512.readUInt32BE(20), 512);
  const maskable = await readFile(new URL('../public/icons/icon-maskable-512.png', import.meta.url));
  assert.equal(maskable.readUInt32BE(16), 512);
  assert.equal(maskable.readUInt32BE(20), 512);
});
