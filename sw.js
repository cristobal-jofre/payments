// Guarda los archivos de la app para abrirla sin internet. Nunca guarda tus gastos.
const CACHE = 'gastos-v2';
const ARCHIVOS = ['./', 'app.js', 'logica.js', 'estilo.css', 'manifest.webmanifest', 'icono-180.png'];
const RUTAS = new Set(ARCHIVOS.map((a) => new URL(a, self.registration.scope).pathname));
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('gastos-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !RUTAS.has(u.pathname)) return;
  // Responde con la copia guardada y la renueva por detrás para la próxima apertura.
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const copia = await c.match(e.request, { ignoreSearch: true });
    const red = fetch(e.request, { cache: 'no-cache' }).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (copia) { e.waitUntil(red.catch(() => {})); return copia; }
    return red;
  }));
});
