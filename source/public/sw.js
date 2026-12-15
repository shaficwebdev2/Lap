const CACHE_NAME = 'logistics-pwa-shell-v1';
const SHELL = ['/', '/offline.html', '/manifest.webmanifest', '/brand-mark.svg', '/brand-wordmark.svg', '/icons/icon-192.png', '/icons/icon-512.png', '/home.css', '/home.js'];
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE_NAME) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Never cache API responses, authenticated workspaces, uploads or customer documents.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/review') || url.pathname.startsWith('/admin') || url.pathname.startsWith('/oauth/') || url.pathname.startsWith('/webhooks/')) {
    if (request.mode === 'navigate') event.respondWith(fetch(request).catch(() => caches.match('/offline.html')));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then(response => {
      if (response.ok && url.pathname === '/') caches.open(CACHE_NAME).then(cache => cache.put('/', response.clone()));
      return response;
    }).catch(async () => (await caches.match('/')) || caches.match('/offline.html')));
    return;
  }
  if (SHELL.includes(url.pathname)) {
    event.respondWith(caches.match(request).then(cached => cached || fetch(request)));
  }
});
