import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('PWA manifest defines one installable application and required icon sizes', async () => {
  const manifest = JSON.parse(await read('../public/manifest.webmanifest'));
  assert.equal(manifest.name, 'Lap Logistics Operations');
  assert.equal(manifest.short_name, 'Lap');
  assert.equal(manifest.theme_color, '#102b35');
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
  assert.match(review, /src="\/brand\/lap-emblem\.webp"/);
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


test('supplied LAP artwork is wired in: lockup, emblem, PWA icons and favicons', async () => {
  const landing = await read('../public/index.html');
  const review = await read('../public/review.html');
  const admin = await read('../public/admin.html');
  const offline = await read('../public/offline.html');
  assert.match(landing, /src="\/brand\/lap-logo\.webp"/);
  assert.match(landing, /rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png"/);
  assert.match(review, /src="\/brand\/lap-logo\.webp"/);
  assert.match(admin, /src="\/brand\/lap-emblem\.webp"/);
  assert.match(offline, /src="\/brand\/lap-emblem\.webp"/);
  for (const [name, html] of Object.entries({ landing, review, admin, offline })) {
    assert.match(html, /rel="icon" href="\/favicon\.ico"/, `${name} should declare a favicon`);
    assert.doesNotMatch(html, /brand-mark\.svg|brand-wordmark\.svg/, `${name} should no longer use the old SVG marks`);
  }
});

test('brand and icon files have the expected formats and sizes', async () => {
  const bytes = path => readFile(new URL(path, import.meta.url));
  const png = async (path, size) => {
    const b = await bytes(path);
    assert.equal(b.subarray(1, 4).toString(), 'PNG', `${path} is not a PNG`);
    assert.equal(b.readUInt32BE(16), size, `${path} width`);
    assert.equal(b.readUInt32BE(20), size, `${path} height`);
  };
  await png('../public/icons/icon-192.png', 192);
  await png('../public/icons/icon-512.png', 512);
  await png('../public/icons/icon-maskable-512.png', 512);
  await png('../public/icons/apple-touch-icon.png', 180);
  await png('../public/icons/favicon-32.png', 32);
  for (const path of ['../public/brand/lap-logo.webp', '../public/brand/lap-emblem.webp']) {
    const b = await bytes(path);
    assert.equal(b.subarray(0, 4).toString(), 'RIFF', `${path} is not RIFF`);
    assert.equal(b.subarray(8, 12).toString(), 'WEBP', `${path} is not WebP`);
    assert.ok(b.length < 150_000, `${path} should stay light for mobile data`);
  }
  const ico = await bytes('../public/favicon.ico');
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
});

test('every service-worker shell asset and every page-referenced brand asset has a server route', async () => {
  const server = await read('../src/server.mjs');
  const worker = await read('../public/sw.js');
  const shell = JSON.parse(worker.match(/const SHELL = (\[[^\]]*\])/)[1].replaceAll("'", '"'));
  for (const path of shell) assert.ok(server.includes(`'${path}':`), `${path} is precached but not served`);
  for (const file of ['index.html', 'review.html', 'admin.html', 'offline.html']) {
    const html = await read(`../public/${file}`);
    for (const [, path] of html.matchAll(/(?:src|href)="(\/(?:brand|icons)\/[^"]+|\/favicon\.ico)"/g)) {
      assert.ok(server.includes(`'${path}':`), `${file} references ${path} but the server does not serve it`);
    }
  }
});

test('platform admin and company workspace are separate installable PWAs with isolated scopes', async () => {
  const adminManifest = JSON.parse(await read('../public/admin-manifest.webmanifest'));
  const reviewManifest = JSON.parse(await read('../public/review-manifest.webmanifest'));
  assert.equal(adminManifest.name, 'Lap Platform Admin');
  assert.equal(adminManifest.start_url, '/admin');
  assert.equal(adminManifest.scope, '/admin');
  assert.equal(reviewManifest.name, 'Lap Company Workspace');
  assert.equal(reviewManifest.start_url, '/review');
  assert.equal(reviewManifest.scope, '/review');
  assert.notEqual(adminManifest.id, reviewManifest.id);

  const admin = await read('../public/admin.html');
  const review = await read('../public/review.html');
  assert.match(admin, /rel="manifest" href="\/admin-manifest\.webmanifest"/);
  assert.match(review, /rel="manifest" href="\/review-manifest\.webmanifest"/);
  assert.match(admin, /admin-pwa\.js/);
  assert.match(review, /review-pwa\.js/);

  const adminRegistration = await read('../public/admin-pwa.js');
  const reviewRegistration = await read('../public/review-pwa.js');
  assert.match(adminRegistration, /register\('\/admin-sw\.js', \{ scope: '\/admin' \}\)/);
  assert.match(reviewRegistration, /register\('\/review-sw\.js', \{ scope: '\/review' \}\)/);

  const adminWorker = await read('../public/admin-sw.js');
  const reviewWorker = await read('../public/review-sw.js');
  assert.match(adminWorker, /lap-platform-admin-shell-v1/);
  assert.match(reviewWorker, /lap-company-workspace-shell-v1/);
  for (const worker of [adminWorker, reviewWorker]) {
    assert.match(worker, /fetch\(request\)\.catch/);
    assert.doesNotMatch(worker, /cache\.put\(request/);
    assert.doesNotMatch(worker, /localStorage|sessionStorage/);
  }

  const server = await read('../src/server.mjs');
  for (const route of ['/admin-manifest.webmanifest', '/review-manifest.webmanifest', '/admin-sw.js', '/review-sw.js', '/admin-pwa.js', '/review-pwa.js']) {
    assert.ok(server.includes(`'${route}':`), `${route} must be served from the repository root`);
  }
});

test('platform and company workspace documents remain distinct server entry points', async () => {
  const server = await read('../src/server.mjs');
  assert.match(server, /'\/admin': \['public\/admin\.html'/);
  assert.match(server, /'\/review': \['public\/review\.html'/);
  assert.match(server, /'\/admin\.js': \['public\/admin\.js'/);
  assert.match(server, /'\/review\.js': \['public\/review\.js'/);
  assert.match(server, /url\.pathname === '\/admin' \? 'platform-admin' : url\.pathname === '\/review' \? 'company-workspace'/);
  assert.match(server, /privateWorkspaceAssets\.has\(url\.pathname\) \? 'no-store'/);
  const admin = await read('../public/admin.html');
  const review = await read('../public/review.html');
  assert.match(admin, /LAP · PRIVATE CONTROL PLANE/);
  assert.match(review, /LAP WORKSPACE/);
  assert.doesNotMatch(admin, /id="workspace" aria-label="Company operations workspace"/);
  assert.doesNotMatch(review, /id="page-overview" class="page active"/);
});

test('admin and company service workers have separate caches and only provide an offline navigation fallback', async () => {
  const adminWorker = await read('../public/admin-sw.js');
  const reviewWorker = await read('../public/review-sw.js');
  assert.match(adminWorker, /lap-platform-admin-shell-v1/);
  assert.match(adminWorker, /lap-platform-admin-shell-/);
  assert.match(reviewWorker, /lap-company-workspace-shell-v1/);
  assert.match(reviewWorker, /lap-company-workspace-shell-/);
  assert.doesNotMatch(adminWorker, /lap-company-workspace-shell/);
  assert.doesNotMatch(reviewWorker, /lap-platform-admin-shell/);
  for (const [name, worker] of [['admin', adminWorker], ['review', reviewWorker]]) {
    assert.match(worker, /request\.method !== 'GET'/);
    assert.match(worker, /url\.origin !== self\.location\.origin/);
    assert.match(worker, /request\.mode === 'navigate'/);
    assert.match(worker, /fetch\(request\)\.catch/);
    assert.match(worker, /cache\.add\('\/offline\.html'\)/);
    assert.doesNotMatch(worker, /cache\.put\(request|cache\.put\(url/);
    assert.doesNotMatch(worker, /caches\.match\(request/);
    assert.ok(worker.includes('self.clients.claim'), `${name} worker should claim its own scope`);
  }
});

test('private workspace HTML and JavaScript are explicitly no-store at the server boundary', async () => {
  const server = await read('../src/server.mjs');
  assert.match(server, /privateWorkspaceAssets = new Set\(\['\/admin', '\/review', '\/admin\.js', '\/review\.js'\]\)/);
  assert.match(server, /privateWorkspaceAssets\.has\(url\.pathname\) \? 'no-store'/);
  assert.match(server, /'\/admin': \['public\/admin\.html'/);
  assert.match(server, /'\/review': \['public\/review\.html'/);
});
