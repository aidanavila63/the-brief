// The Brief service worker: the app shell offline, push notifications.
// Never caches /api/ or anything from another site (Open-Meteo, Notion's
// expiring image links) — those used to pile up in the cache forever.
const CACHE = 'brief-shell-v43';
const SHELL = ['/', '/index.html', '/parse.js', '/preview.js', '/vendor/ssf.js', '/manifest.json',
  '/fonts/young-serif.woff2', '/fonts/figtree-400.woff2', '/fonts/figtree-500.woff2',
  '/fonts/figtree-600.woff2', '/fonts/figtree-700.woff2',
  '/icons/icon-192.png', '/apple-touch-icon.png'];
const SLOW_MS = 3000;   // on a weak signal, the saved app opens after 3 s

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  const network = fetch(req).then(r => {
    if (r.ok && (SHELL.includes(url.pathname) || req.mode === 'navigate')) {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(req.mode === 'navigate' ? '/' : req, copy)).catch(() => {});
    }
    return r;
  });
  const saved = () => caches.match(req).then(r => r || caches.match('/'));

  if (req.mode !== 'navigate') {
    e.respondWith(network.catch(saved));
    return;
  }
  // opening the app: the network, unless it's slower than SLOW_MS and a copy exists
  e.respondWith(new Promise(resolve => {
    let done = false;
    const finish = r => { if (!done && r) { done = true; resolve(r); } };
    const timer = setTimeout(() => caches.match('/').then(finish), SLOW_MS);
    network.then(r => { clearTimeout(timer); finish(r); },
                 () => { clearTimeout(timer); saved().then(r => finish(r || Response.error())); });
  }));
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) {}
  const shows = self.registration.showNotification(d.title || 'The Brief', {
    body: d.body || '',
    tag: d.tag || undefined,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    data: { url: d.url || '/' }
  });
  const badge = (self.navigator && 'setAppBadge' in self.navigator && d.badge)
    ? self.navigator.setAppBadge(d.badge).catch(() => {}) : Promise.resolve();
  e.waitUntil(Promise.all([shows, badge]));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || '/';
  const url = target.startsWith('/') ? target : '/';
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) {
      if ('focus' in c) {
        // an open app moves to the brief instead of just coming forward
        if ('navigate' in c) return c.navigate(url).then(w => (w || c).focus()).catch(() => c.focus());
        c.postMessage({ type: 'open', url: url });
        return c.focus();
      }
    }
    return clients.openWindow(url);
  }));
});
