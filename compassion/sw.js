/* 성애원 컴패션 후원금 관리 시스템 · 서비스 워커 (앱 껍데기만 캐시, 데이터는 항상 네트워크) */
const CACHE = 'compassion-20261229d';
const V = '20261229d';
const CORE = [
  './',
  './index.html',
  './styles.css?v=' + V,
  './config.js?v=' + V,
  './vendor/supabase-js.min.js',
  './vendor/xlsx.full.min.js',
  './js/core.js?v=' + V,
  './js/print.js?v=' + V,
  './js/dashboard.js?v=' + V,
  './js/children.js?v=' + V,
  './js/sheet.js?v=' + V,
  './js/payments.js?v=' + V,
  './js/stats.js?v=' + V,
  './js/archive.js?v=' + V,
  './js/settings.js?v=' + V,
  './js/main.js?v=' + V,
  './manifest.webmanifest?v=' + V,
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // 문서는 네트워크 우선(항상 최신), 오프라인이면 캐시된 껍데기
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // 정적 파일: 캐시 우선 후 네트워크
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    }))
  );
});
