// 달리기 뽑기 오프라인 지원 — 같은 주소(github.io)의 다른 엽쌤 앱과 캐시 저장소를 함께 쓰므로 내 접두어 캐시만 지운다
const CACHE = 'runrun-v3';
const CACHE_PREFIX = 'runrun-v';
const CORE = ['./', './index.html', './manifest.webmanifest', './ys-install.js', './ys-qr.js', './qr.svg', './icons/favicon-32.png', './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const fromCache = () => caches.match(req).then(hit => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined));
  const net = fetch(req).then(res => {
    if (res && res.ok) { const c = res.clone(); caches.open(CACHE).then(x => x.put(req, c)); }
    return res;
  }).catch(() => null);
  // 학교 와이파이가 느릴 때 1.8초 안에 응답이 없으면 캐시를 먼저 보여주고 백그라운드에서 갱신
  e.respondWith(
    Promise.race([
      net.then(r => r || fromCache()),
      new Promise(resolve => setTimeout(() => fromCache().then(hit => hit && resolve(hit)), 1800)),
    ]).then(res => res || fromCache())
  );
});
