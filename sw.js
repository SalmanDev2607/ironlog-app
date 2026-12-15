const CACHE_NAME = 'ironlog-v3.5.0';
const APP_URL = new URL('./', self.registration.scope);
const SHELL_URL = new URL('index.html', APP_URL).href;
const CORE_ASSETS = [
  './',
  './index.html',
  './privacy.html',
  './manifest.webmanifest',
  './css/styles.css',
  './js/app.js',
  './js/chatbot.js',
  './js/state.js',
  './js/exercises.js',
  './js/exercise-videos.js',
  './js/planner.js',
  './js/timer.js',
  './js/icons.js',
  './js/firebase-config.js',
  './js/firebase-backup.js',
  './js/firebase.js',
  './js/sync.js',
  './icons/icon.svg',
  './icons/ironlog-192.png',
  './icons/ironlog-512.png',
  './assets/barbell-hero.jpg'
];
const CACHEABLE_CDNS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(
    CORE_ASSETS.map(path => new Request(new URL(path, APP_URL), { cache: 'reload' }))
  )));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('ironlog-') && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isApp = url.origin === APP_URL.origin && url.pathname.startsWith(APP_URL.pathname);
  const isCdnAsset = CACHEABLE_CDNS.includes(url.origin) && ['script', 'style', 'font'].includes(req.destination);
  if (!isApp && !isCdnAsset) return;

  const isShell = req.mode === 'navigate' && (url.pathname === APP_URL.pathname || url.pathname === new URL(SHELL_URL).pathname);
  const cacheKey = isShell ? SHELL_URL : req;
  const isAppCode = isApp && !url.pathname.startsWith(APP_URL.pathname + 'js/vendor/') && (req.mode === 'navigate' || /\.(js|css|html|webmanifest)$/.test(url.pathname));
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    if (!isAppCode) {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    }
    try {
      const response = await fetch(req);
      if (response.ok || response.type === 'opaque') {
        try { await cache.put(cacheKey, response.clone()); } catch (err) {
          console.warn('IronLog could not cache an asset:', err);
        }
      } else if (response.status >= 500) {
        return await cache.match(cacheKey) || response;
      }
      return response;
    } catch {
      return await cache.match(cacheKey) || Response.error();
    }
  })());
});
