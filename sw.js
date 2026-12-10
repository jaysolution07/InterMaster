const CACHE_NAME = 'intermaster-v7';
const APP_PAGE = './index.html';
const LEGACY_PAGES = ['./InterMaster.html', './1InterMaster.html'];
const APP_ICONS = [
  './intermaster-favicon-512.png',
  './intermaster-favicon-192.png',
  './intermaster-favicon-180.png',
  './intermaster-favicon-32.png'
];

const APP_SHELL = [
  APP_PAGE,
  ...LEGACY_PAGES,
  './manifest.webmanifest',
  ...APP_ICONS
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.all(APP_SHELL.map(url => cache.add(url).catch(() => null))))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const hadOldCache = keys.some(key => key !== CACHE_NAME);
    await Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
    if (!hadOldCache) return;

    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    await Promise.all(windows.map(client => {
      const target = new URL(APP_PAGE, self.location).href;
      if (typeof client.navigate === 'function') return client.navigate(target);
      return Promise.resolve();
    }));
  })());
});

function isAppIcon(url) {
  const path = url.pathname.toLowerCase();
  return APP_ICONS.some(icon => path.endsWith(icon.slice(1).toLowerCase()))
    || path.endsWith('/intermaster-icon.svg')
    || path.endsWith('/favicon.ico');
}

async function networkFirstIcon(request) {
  const url = new URL(request.url);
  const legacySvg = url.pathname.toLowerCase().endsWith('/intermaster-icon.svg');
  const targetUrl = legacySvg ? new URL('./intermaster-favicon-512.png', self.location).href : request.url;
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(targetUrl, { cache: 'no-store' });
    if (response && response.ok) {
      await cache.put(targetUrl, response.clone());
      return response;
    }
  } catch (error) {}
  return (await cache.match(targetUrl))
    || (await cache.match('./intermaster-favicon-512.png'))
    || fetch(targetUrl);
}

function isAppDocument(url) {
  const path = url.pathname.toLowerCase();
  return path.endsWith('/')
    || path.endsWith('/index.html')
    || path.endsWith('/intermaster.html')
    || path.endsWith('/1intermaster.html');
}

function canCache(request, response) {
  const url = new URL(request.url);
  return request.method === 'GET'
    && url.origin === self.location.origin
    && response
    && response.ok
    && response.type === 'basic';
}

function offlineResponse() {
  return new Response(
    '<!doctype html><html lang="fr"><meta charset="utf-8"><title>InterMaster</title><body><h1>InterMaster est hors ligne</h1><p>Rechargez la page quand la connexion revient.</p></body></html>',
    {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' }
    }
  );
}

async function cachedAppPage() {
  const cache = await caches.open(CACHE_NAME);
  return (await cache.match(APP_PAGE))
    || (await cache.match('./InterMaster.html'))
    || (await cache.match('./1InterMaster.html'))
    || offlineResponse();
}

async function networkAppShell() {
  const candidates = [new URL(APP_PAGE, self.location).href]
    .concat(LEGACY_PAGES.map(page => new URL(page, self.location).href));

  for (const url of candidates) {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (response && response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(APP_PAGE, response.clone());
        return response;
      }
    } catch (error) {}
  }

  return cachedAppPage();
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' || isAppDocument(url)) {
    event.respondWith(networkAppShell());
    return;
  }

  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('.webmanifest') || isAppIcon(url)) {
    event.respondWith(
      url.pathname.endsWith('/sw.js') || url.pathname.endsWith('.webmanifest')
        ? fetch(request, { cache: 'no-store' })
        : networkFirstIcon(request)
    );
    return;
  }

  event.respondWith(
    caches.match(request).then(cached => {
      const fetchPromise = fetch(request)
        .then(response => {
          if (canCache(request, response)) {
            const copy = response.clone();
            caches.open(CACHE_NAME)
              .then(cache => cache.put(request, copy))
              .catch(() => {});
          }
          return response;
        })
        .catch(() => cached || new Response('', { status: 504 }));
      return cached || fetchPromise;
    })
  );
});
