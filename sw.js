// Le site est toujours lu sur Internet : une mise à jour arrive donc tout de suite.
// Seule la page « hors connexion » est gardée dans l'appareil.
const CACHE = 'mb-hors-connexion-1';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add(new Request('/hors-connexion.html', { cache: 'reload' }))));
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mb-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (new URL(request.url).origin !== location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.match('/hors-connexion.html')));
  } else if (request.method === 'GET' && ['script', 'style', 'manifest'].includes(request.destination)) {
    // Vérifie auprès du serveur que le code est à jour, pour ne pas mélanger deux versions.
    event.respondWith(fetch(request, { cache: 'no-cache' }));
  }
});
