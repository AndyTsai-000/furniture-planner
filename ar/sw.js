// AR 試擺間 Service Worker
// 1. iPhone AR（Quick Look）只有「網站上的檔案」才會遵守「不能縮放」：網頁當場產生的 iPhone 模型存進 ar-usdz 快取，這裡用一般網址提供。
// 2. 網路不好時也能開：頁面和建模程式先用網路（4 秒沒回應就用快取）；模型、縮圖網址帶版本號（?v=），用過就存起來，
//    版本號變了就是新檔案，會重新下載並刪掉舊版。
const RT = 'ar-rt2', CDN = 'ar-cdn', USDZ = 'ar-usdz';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (![RT, CDN, USDZ].includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));

async function cacheFirst(e, key) {
  const cache = await caches.open(RT), hit = await cache.match(key);
  if (hit) return hit;
  const r = await fetch(e.request);
  if (r.ok && r.status === 200) {
    const path = new URL(key).pathname;
    e.waitUntil((async () => { await cache.put(key, r.clone()); for (const q of await cache.keys()) { const u = new URL(q.url); if (u.pathname === path && q.url !== key) await cache.delete(q); } })());
  }
  return r;
}
async function netFirst(e, key) {   // 建模程式：先用網路，沒網路才用快取
  const cache = await caches.open(RT);
  const net = fetch(e.request).then(r => { if (r.ok) cache.put(key, r.clone()); return r; });
  try { const r = await Promise.race([net, new Promise(res => setTimeout(res, 4000)).then(() => null)]); if (r) return r; } catch (err) {}
  const hit = await cache.match(key); return hit || net;
}
async function pageFirst(e, key) {
  const cache = await caches.open(RT);
  const net = fetch(e.request).then(r => { if (r.ok) cache.put(key, r.clone()); return r; });
  const timeout = new Promise(res => setTimeout(res, 4000));
  try {
    const r = await Promise.race([net, timeout.then(() => null)]);
    if (r) return r;
  } catch (err) {}
  const hit = await cache.match(key, { ignoreSearch: true });
  return hit || net;
}
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.pathname.includes('/usdz-gen/')) {
    e.respondWith(caches.open(USDZ).then(c => c.match(u.origin + u.pathname)).then(r => r || new Response('not found', { status: 404 })));
    return;
  }
  if (req.headers.has('range')) return;
  if (u.origin === location.origin) {
    const scope = new URL(self.registration.scope);
    if (!u.pathname.startsWith(scope.pathname) || /\.usdz$/.test(u.pathname)) return;   // iPhone 正式 AR 檔直接走網路
    const key = u.origin + u.pathname, vkey = u.origin + u.pathname + u.search;
    if (req.mode === 'navigate' || u.pathname === scope.pathname || u.pathname.endsWith('/index.html')) { e.respondWith(pageFirst(e, scope.href)); return; }
    if (/\/(models|thumbs)\//.test(u.pathname)) { e.respondWith(cacheFirst(e, vkey)); return; }
    if (/\/materials\/|\/(engine|frame)\.js$/.test(u.pathname)) { e.respondWith(netFirst(e, key)); return; }
    return;
  }
  // 固定版本的外部程式庫（model-viewer、three.js、QR Code、字型）
  if (/^(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(u.hostname)) {
    e.respondWith(caches.open(CDN).then(async c => {
      const hit = await c.match(req); if (hit) return hit;
      const r = await fetch(req); if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r;
    }));
  }
});
