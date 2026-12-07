// WeekendGap 최소 서비스워커: 정적 자산(/_astro, /icons, 파비콘)만 캐시한다.
// 가격·API·HTML·JSON은 절대 캐시하지 않는다(네트워크 그대로). 거래소 WebSocket은 서비스워커를 거치지 않는다.
const CACHE = 'wg-static-v1';
const STATIC = /^\/(_astro\/|icons\/|favicon|apple-touch-icon|icon-\d+\.png)/;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !STATIC.test(u.pathname)) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request);
    if (hit) return hit;
    const r = await fetch(e.request);
    if (r.ok) c.put(e.request, r.clone());
    return r;
  }));
});
