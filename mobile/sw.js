/* Offline shell for the phone app. App files are served cache-first and refreshed in the background;
   the connector (another origin) is never cached, so sync always talks to the live server.
   Bump VERSION when shipping, so old caches are cleared. */
const VERSION = 'st-mobile-6';
const SHELL = [
  './', './index.html', './app.js', './style.css', './manifest.webmanifest', './favicon.svg', './icon-192.png', './apple-touch-icon.png',
  '../web/practice.js', '../web/learning.js', '../curriculum/manifest.json', '../curriculum/maths.json', '../curriculum/further-maths.json',
  '../curriculum/physics.json', '../curriculum/esat.json', '../curriculum/resources.json', '../demo/data.json',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || fresh;
  }));
});
