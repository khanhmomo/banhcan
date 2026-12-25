/*
 * Bánh căn Cô My — service worker.
 * Privacy-conscious caching: static public assets only. Never caches
 * navigations, API responses, or any authenticated operational data.
 */
const STATIC_CACHE = 'bcmy-static-v1';
const STATIC_ASSETS = [
  '/icons/logo-96.png',
  '/icons/icon-32.png',
  '/icons/icon-180.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/maskable-192.png',
  '/icons/maskable-512.png',
];

const OFFLINE_HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>Bánh căn Cô My</title>
<style>
  body { margin: 0; font-family: ui-sans-serif, system-ui, sans-serif; background: #f5f5f4;
         display: flex; min-height: 100dvh; align-items: center; justify-content: center; padding: 24px; }
  main { max-width: 320px; text-align: center; }
  h1 { font-size: 18px; color: #1c1917; margin: 0 0 8px; }
  p { font-size: 14px; color: #57534e; line-height: 1.5; margin: 0 0 16px; }
  button { min-height: 44px; padding: 0 20px; border: 0; border-radius: 8px;
           background: #b43b0c; color: #fff; font-size: 14px; font-weight: 600; }
</style>
</head>
<body>
<main>
  <h1>Mất kết nối</h1>
  <p>Không có kết nối Internet. Vui lòng kiểm tra mạng và thử lại.</p>
  <button type="button" onclick="location.reload()">Thử lại</button>
</main>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_ASSETS)).catch(() => undefined),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key !== STATIC_CACHE).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

function isStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  if (url.pathname.startsWith('/icons/')) return true;
  // Next.js build assets are content-hashed — safe to cache long-term.
  if (url.pathname.startsWith('/_next/static/')) return true;
  return false;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Never touch API routes or server actions.
  if (url.pathname.startsWith('/api/') || request.headers.has('next-action')) return;

  // Navigations: network only, with a Vietnamese offline fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(
        () =>
          new Response(OFFLINE_HTML, {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          }),
      ),
    );
    return;
  }

  if (!isStaticAsset(url)) return;

  // Static assets: cache-first, then refresh the cache in the background.
  event.respondWith(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      const cached = await cache.match(request);
      const network = fetch(request)
        .then((response) => {
          if (response.ok) cache.put(request, response.clone()).catch(() => undefined);
          return response;
        })
        .catch(() => undefined);
      return cached ?? (await network) ?? Response.error();
    })(),
  );
});
