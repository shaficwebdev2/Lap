const CACHE_NAME = 'lap-pwa-shell-v3';
const CACHE_PREFIX = 'lap-pwa-shell-';
const SHELL = ['/', '/offline.html', '/manifest.webmanifest', '/brand/lap-logo.webp', '/brand/lap-emblem.webp', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png', '/icons/favicon-32.png', '/favicon.ico', '/home.css', '/home.js'];
const PRIVATE_ROOTS = ['/api', '/review', '/admin', '/oauth', '/webhooks', '/uploads', '/storage'];
const isPrivatePath = pathname => PRIVATE_ROOTS.some(root => pathname === root || pathname.startsWith(`${root}/`));
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(SHELL);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Authenticated workspaces, APIs, integrations and customer files are network-only.
  if (isPrivatePath(url.pathname)) {
    if (request.mode === 'navigate') event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match('/offline.html')) || Response.error();
    }));
    return;
  }
  if (request.mode === 'navigate') {
    if (url.pathname !== '/') return;
    event.respondWith(fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put('/', copy));
      }
      return response;
    }).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match('/')) || (await cache.match('/offline.html')) || Response.error();
    }));
    return;
  }
  if (SHELL.includes(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(request)) || fetch(request);
    })());
  }
});
