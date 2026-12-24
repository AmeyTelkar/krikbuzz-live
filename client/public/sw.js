// Krikbuzz Live service worker (versioned app shell + Web Push handler)
// Security guarantee: NEVER caches /api/* authenticated endpoints, tokens, or private chat.
const SHELL_CACHE = 'krikbuzz-shell-v3';
const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/favicon.svg',
  '/theme-init.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-512-maskable.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(async (cache) => {
      // Precache static shell assets first
      await cache.addAll(SHELL_ASSETS);
      // Parse /index.html so hashed Vite JS/CSS/font bundles work offline on the very first visit
      try {
        const res = await fetch('/index.html', { cache: 'no-cache' });
        if (res.ok) {
          const html = await res.text();
          await cache.put(
            '/index.html',
            new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }),
          );
          const matches = [
            ...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css|woff2))"/g),
          ].map((m) => m[1]);
          const uniqueAssets = [...new Set(matches)];
          if (uniqueAssets.length > 0) {
            await cache.addAll(uniqueAssets);
          }
        }
      } catch {
        // Non-fatal; runtime fetch handler caches assets as they load
      }
    }),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Never cache API calls, tokens, or WebSocket upgrades
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() =>
        caches.match('/index.html').then((r) => r || new Response('Offline', { status: 503 })),
      ),
    );
    return;
  }

  // Match ignoring Vary: Origin and query strings so same-origin <script type="module" crossorigin>
  // and font requests always hit the precached shell assets while offline.
  event.respondWith(
    caches
      .match(url.pathname, { ignoreVary: true, ignoreSearch: true })
      .then((cached) => {
        if (cached) return cached;
        return caches.match(req, { ignoreVary: true });
      })
      .then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok && res.type === 'basic') {
            const clone = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put(url.pathname, clone));
          }
          return res;
        });
      }),
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) return;
  let data = { title: 'Krikbuzz Live', body: 'Wicket update!', url: '/' };
  try {
    data = event.data.json();
  } catch {
    data.body = event.data.text();
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: data.seq ? `wicket-${data.seq}` : 'krikbuzz-wicket',
      data: { url: data.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes(targetUrl) && 'focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl);
    }),
  );
});
