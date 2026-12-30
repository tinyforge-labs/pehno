// Pehno service worker: makes it installable, opens fast, and shows the last version if the internet drops.
// App files: try the network first (so updates show up), fall back to the saved copy. Data and AI calls are never cached.
const CACHE = 'pehno-v1';
const SHELL = ['/', '/index.html', '/css/app.css', '/js/config.js', '/js/core.js', '/js/ai.js', '/js/app.js', '/vendor/supabase.js', '/img/icon.svg', '/img/icon-192.png', '/manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('/'))));
});
