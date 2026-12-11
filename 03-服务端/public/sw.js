const C = ['/', '/style.css', '/app.js', '/icon.svg', '/manifest.webmanifest'];
self.addEventListener('install', (e) => e.waitUntil(caches.open('v1').then((c) => c.addAll(C))));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || e.request.url.indexOf('/api/') >= 0) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
