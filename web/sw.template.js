/* Keeps a copy of the pages for the counter and the bus. The browser still asks our host for this file when one opens. It passes nothing else on. */
const CACHE = 'farebox-__VERSION__';
const FILES = __FILES__;
const PAGES = ['/counter', '/ride', '/report', '/'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  const path = url.pathname;
  if (path.startsWith('/api/') || path === '/baseline') return;
  // The front page is asked for fresh, so that nobody is left with an old one. The other pages come from the copy.
  if (path === '/')
    return e.respondWith(fetch(e.request).catch(() => caches.match('/', { ignoreVary: true })));
  const key = PAGES.includes(path) ? path : e.request;
  e.respondWith(
    caches.match(key, { ignoreSearch: true, ignoreVary: true }).then(
      (hit) =>
        hit ??
        fetch(e.request).then((res) => {
          if (res.ok && path.startsWith('/assets/')) {
            const copy = res.clone();
            void caches.open(CACHE).then((c) => c.put(e.request, copy));
          }
          return res;
        }),
    ),
  );
});
