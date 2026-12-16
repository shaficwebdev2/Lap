import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const read = path => readFile(new URL(path, import.meta.url), 'utf8');

async function createWorkerHarness() {
  const listeners = {};
  const store = new Map();
  const deleted = [];
  const cacheApi = {
    async open(name) {
      if (!store.has(name)) store.set(name, new Map());
      const entries = store.get(name);
      return {
        async addAll(urls) { for (const url of urls) entries.set(url, new Response(`cached:${url}`)); },
        async put(key, value) { entries.set(typeof key === 'string' ? key : new URL(key.url).pathname, value); },
        async match(key) { return entries.get(typeof key === 'string' ? key : new URL(key.url).pathname); }
      };
    },
    async keys() { return [...store.keys()]; },
    async delete(name) { deleted.push(name); return store.delete(name); }
  };
  const context = {
    self: { location: { origin: 'https://lap.test' }, addEventListener: (name, fn) => { listeners[name] = fn; }, skipWaiting: async () => {}, clients: { claim: async () => {} } },
    caches: cacheApi,
    URL,
    Response,
    fetch: async request => new Response(`network:${request.url}`, { status: 200 }),
  };
  vm.runInNewContext(await read('../public/sw.js'), context);
  return { listeners, store, deleted, cacheApi, context };
}

test('activation only removes obsolete Lap-owned caches', async () => {
  const h = await createWorkerHarness();
  h.store.set('other-product-cache', new Map());
  h.store.set('lap-pwa-shell-v1', new Map());
  let waited;
  h.listeners.activate({ waitUntil: promise => { waited = promise; } });
  await waited;
  assert.deepEqual(h.deleted, ['lap-pwa-shell-v1']);
  assert.ok(h.store.has('other-product-cache'));
});

test('install precaches only the public Lap shell', async () => {
  const h = await createWorkerHarness();
  let waited;
  h.listeners.install({ waitUntil: promise => { waited = promise; } });
  await waited;
  const keys = [...h.store.get('lap-pwa-shell-v2').keys()];
  assert.ok(keys.includes('/'));
  assert.ok(keys.includes('/offline.html'));
  assert.ok(keys.includes('/icons/icon-maskable-512.png'));
  assert.ok(!keys.some(key => key.startsWith('/review') || key.startsWith('/admin') || key.startsWith('/api')));
});

test('private routes are network-only and never intercepted for subresources', async () => {
  const h = await createWorkerHarness();
  for (const path of ['/api/v1/shipments', '/review', '/review.js', '/admin', '/oauth/callback', '/webhooks/whatsapp', '/uploads/file.pdf', '/storage/private']) {
    let intercepted = false;
    h.listeners.fetch({ request: { method: 'GET', url: `https://lap.test${path}`, mode: 'cors' }, respondWith: () => { intercepted = true; } });
    assert.equal(intercepted, false, `${path} should not be intercepted`);
  }
});

test('offline private navigation shows public offline notice without caching private content', async () => {
  const h = await createWorkerHarness();
  const cache = await h.cacheApi.open('lap-pwa-shell-v2');
  await cache.put('/offline.html', new Response('offline-notice'));
  h.context.fetch = async () => { throw new Error('offline'); };
  let result;
  h.listeners.fetch({ request: { method: 'GET', url: 'https://lap.test/review', mode: 'navigate' }, respondWith: promise => { result = promise; } });
  assert.equal(await (await result).text(), 'offline-notice');
  assert.deepEqual([...h.store.get('lap-pwa-shell-v2').keys()], ['/offline.html']);
});

test('root navigation uses only the Lap-owned cache as offline fallback', async () => {
  const h = await createWorkerHarness();
  const own = await h.cacheApi.open('lap-pwa-shell-v2');
  await own.put('/', new Response('lap-root'));
  await h.cacheApi.open('foreign-cache').then(cache => cache.put('/', new Response('foreign-root')));
  h.context.fetch = async () => { throw new Error('offline'); };
  let result;
  h.listeners.fetch({ request: { method: 'GET', url: 'https://lap.test/', mode: 'navigate' }, respondWith: promise => { result = promise; } });
  assert.equal(await (await result).text(), 'lap-root');
});

test('manifest and landing page provide safe platform-specific install guidance', async () => {
  const manifest = JSON.parse(await read('../public/manifest.webmanifest'));
  assert.equal(manifest.short_name, 'Lap');
  assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable' && icon.sizes === '512x512'));
  assert.ok(manifest.shortcuts.some(item => item.url === '/review'));
  assert.ok(!manifest.shortcuts.some(item => item.url.includes('/admin')));
  const html = await read('../public/index.html');
  assert.match(html, /Safari, tap Share, then Add to Home Screen/);
  assert.match(html, /id="connection-status"/);
  assert.doesNotMatch(html, /href="\/admin"/);
  const server = await read('../src/server.mjs');
  assert.match(server, /'\/icons\/icon-maskable-512\.png'/);
});
