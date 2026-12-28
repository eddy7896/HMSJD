/*
 * Service worker for the staff app: keeps the app itself (page, scripts, styles, icons) on the phone so it opens
 * with no connection. It never touches the API or any other address: money, sign-in and sync always go
 * straight to the network, and the offline queue lives in the app, not here.
 */
const CACHE = 'hmsjd-staff-shell-v2';
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(SHELL);
      // Also keep the scripts and styles the page names, so the first offline start already works.
      const page = await (await fetch('/', { cache: 'no-store' })).text();
      const assets = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
      await cache.addAll(assets);
      // Fonts are named inside the styles, so read those too: the first offline start then has the right type.
      const fonts = new Set();
      for (const sheet of assets.filter((u) => u.endsWith('.css'))) {
        const css = await (await cache.match(sheet))?.text();
        // Only the letters this app uses (Latin and Arabic script); other scripts are kept if ever asked for.
        for (const m of (css ?? '').matchAll(/url\((\/assets\/[^)]*-(?:latin|arabic)-\d+-[^)]+\.woff2)\)/g))
          fonts.add(m[1]);
      }
      await cache.addAll([...fonts]);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api')) return;

  if (request.mode === 'navigate') {
    // The page: the network when there is one, otherwise the copy on the phone.
    event.respondWith(fetch(request).catch(async () => (await caches.match('/')) ?? Response.error()));
    return;
  }
  // Scripts, styles, icons: the copy on the phone at once, refreshed quietly from the network.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      const refresh = fetch(request)
        .then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => null);
      return cached ?? (await refresh) ?? Response.error();
    })(),
  );
});
