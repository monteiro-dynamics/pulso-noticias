// Guarda o app para abrir na hora e funcionar sem internet.
// - App (página, ícones, fontes): abre do aparelho e se atualiza em segundo plano.
// - Notícias (data/*.json): sempre tenta a rede; sem rede (ou rede lenta demais), usa a última cópia.
// - Fotos (miniaturas do wsrv.nl): guardadas no aparelho, até as 300 mais recentes.
const CACHE = 'pulso-v3';
const FOTOS = 'pulso-fotos-v1';
const MAX_FOTOS = 300;
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'fonts/inter.woff2', 'fonts/newsreader.woff2'];

self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== FOTOS).map(k => caches.delete(k)))));
  self.clients.claim();
});

const put = (name, key, res) => caches.open(name).then(c => c.put(key, res));
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('lento')), ms))]);

async function trimFotos() {
  const c = await caches.open(FOTOS), keys = await c.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_FOTOS)).map(k => c.delete(k)));
}

// Miniatura: do aparelho, se já tiver; senão da rede (pedido com CORS para poder guardar sem ocupar espaço demais).
async function foto(req) {
  const hit = await caches.match(req.url, { cacheName: FOTOS });
  if (hit) return hit;
  try {
    const r = await fetch(req.url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (r.ok) { put(FOTOS, req.url, r.clone()).then(() => Math.random() < 0.1 && trimFotos()); return r; }
  } catch {}
  return fetch(req);
}

// Notícias: rede primeiro (até 8 s); se falhar, a última cópia guardada.
async function dados(req, key) {
  const net = fetch(req).then(r => { if (r.ok) put(CACHE, key, r.clone()); return r; });
  net.catch(() => {});
  try { return await withTimeout(net, 8000); } catch {
    const old = await caches.match(key, { cacheName: CACHE });
    return old || net;
  }
}

// App: do aparelho na hora; a versão nova baixa em segundo plano para a próxima abertura.
async function app(e, key) {
  const old = await caches.match(key, { cacheName: CACHE, ignoreSearch: true });
  const net = fetch(e.request).then(r => { if (r.ok && r.type === 'basic') put(CACHE, key, r.clone()); return r; });
  if (old) { e.waitUntil(net.catch(() => {})); return old; }
  try { return await net; } catch { return (await caches.match('index.html', { cacheName: CACHE })) || Response.error(); }
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.hostname === 'wsrv.nl') return e.respondWith(foto(e.request));
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/data/')) return e.respondWith(dados(e.request, url.origin + url.pathname));
  const key = e.request.mode === 'navigate' ? new URL('index.html', self.registration.scope).href : url.origin + url.pathname;
  e.respondWith(app(e, key));
});
