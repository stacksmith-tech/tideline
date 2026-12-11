const CACHE_NAME = 'tideline-cache-v2';

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/sql-wasm.wasm',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/icon.svg',
];

const DEV_BYPASS_PREFIXES = [
  '/@vite/',
  '/@react-refresh',
  '/@fs/',
  '/@id/',
  '/src/',
  '/node_modules/',
];

const CACHE_FIRST_EXACT_PATHS = new Set([
  '/sql-wasm.wasm',
  '/pdf.worker.min.mjs',
  '/manifest.webmanifest',
  '/icon-192.png',
  '/icon-512.png',
  '/icon.svg',
]);

function isViteDevPath(pathname) {
  return DEV_BYPASS_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function isCacheFirstPath(pathname) {
  return (
    CACHE_FIRST_EXACT_PATHS.has(pathname) ||
    pathname.startsWith('/assets/')
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      cache.put('/index.html', response.clone()).catch(() => {});
    }
    return response;
  } catch {
    const fallback =
      (await cache.match('/index.html')) ||
      (await cache.match('/')) ||
      (await cache.match(request));
    if (fallback) {
      return fallback;
    }
    throw new Error('Offline and no cached index.html available');
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Only handle same-origin GET requests
  if (request.method !== 'GET') {
    return;
  }

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) {
    return;
  }

  // Bypass Vite dev server & HMR endpoints cleanly
  if (isViteDevPath(url.pathname)) {
    return;
  }

  // Cache-First for WASM, PDF worker, hashed Vite assets, manifest, and icons
  if (isCacheFirstPath(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // Network-First with offline fallback to /index.html for navigations
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }
});
