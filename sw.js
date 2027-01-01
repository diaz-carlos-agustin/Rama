// Guarda solo la interfaz. Nunca intercepta ni guarda llamadas a OpenRouter.
const CACHE = 'rama-2'; // cambiar en cada versión publicada
const ARCHIVOS = ['./', './estilos.css', './app.js', './manifest.webmanifest', './icono-192.png', './icono-512.png', './icono-maskable-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('rama-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (e.request.mode === 'navigate') {
    // Primero la red, para recibir las correcciones; sin red, la copia guardada.
    e.respondWith((async () => {
      const guardada = await caches.match('./', { cacheName: CACHE });
      try {
        const res = await fetch(e.request, { signal: guardada ? AbortSignal.timeout(4000) : undefined });
        if (res.ok) { (await caches.open(CACHE)).put('./', res.clone()); return res; }
        return guardada || res;
      } catch (err) {
        if (guardada) return guardada;
        throw err;
      }
    })());
    return;
  }
  e.respondWith(caches.match(e.request, { cacheName: CACHE }).then((r) => r || fetch(e.request)));
});
