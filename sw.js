// 極簡放行型 Service Worker（Zero-API-Overhead Pass-Through Shell SW）
// 僅輕量快取同源靜態殼層（Network-First），所有外部地圖／資料庫／解析 API 100% 原生直通不干預
const CACHE_NAME = 'date-map-shell-v53';

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/tokens.css',
  './css/theme.css',
  './css/components.css',
  './js/icons.js',
  './js/vrr-physics.js',
  './js/pwa.js',
  './js/sheet.js',
  './js/carousel.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

const EXTERNAL_BYPASS_DOMAINS = [
  'googleapis.com',
  'gstatic.com',
  'firebaseio.com',
  'firebasedatabase.app',
  'workers.dev',
  'openstreetmap.org',
  'tailwindcss.com',
  'unpkg.com',
  'apple.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // 鐵律：非同源請求或任一外部 API 網域 100% 直接放行（絕不呼叫 respondWith）
  if (url.origin !== self.location.origin) return;
  const host = url.hostname.toLowerCase();
  for (let i = 0; i < EXTERNAL_BYPASS_DOMAINS.length; i++) {
    if (host.includes(EXTERNAL_BYPASS_DOMAINS[i])) return;
  }

  // 同源靜態殼層：Network-First（部署更新立即生效，導覽請求帶 ?share_text=... 等參數皆以 ignoreSearch 命中快取）
  event.respondWith(
    fetch(req)
      .then((networkRes) => {
        if (networkRes && networkRes.ok && networkRes.type === 'basic') {
          const clone = networkRes.clone();
          const cacheKey = (req.mode === 'navigate' && url.search) ? './index.html' : req;
          caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, clone)).catch(() => {});
        }
        return networkRes;
      })
      .catch(() => caches.match(req, { ignoreSearch: req.mode === 'navigate' })
        .then((cached) => cached || (req.mode === 'navigate' ? caches.match('./index.html', { ignoreSearch: true }) : Response.error()))
      )
  );
});
