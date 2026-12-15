// Cachea la app como respaldo offline. Intenta siempre la red primero para que las
// actualizaciones lleguen. Los DXF y los cálculos nunca se guardan.
const CACHE = 'nesting-v32-dark-workspace';
const ASSETS = [
  './',
  './index.html',
  './css/workspace-dark.css',
  './css/workspace-dark.css?v=1',
  './js/workspace-shell.js',
  './js/workspace-shell.js?v=1',
  './js/app.js',
  './js/dxf.js',
  './js/nester.js',
  './js/maxrects.js',
  './js/nest-quality.js',
  './js/project-io.js',
  './js/compact-plan.js',
  './js/contour-search.js',
  './js/nfp-convex.js',
  './js/nfp-concave.js',
  './js/remnant-inventory.js',
  './js/cut-preparation.js',
  './js/profiles.js',
  './js/profile-optimizer.js',
  './js/profile-multi-stock.js',
  './js/app.js?v=31',
  './js/profiles.js?v=5',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/logo.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; // jsPDF desde CDN: red normal
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
