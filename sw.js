// 極簡放行型 Service Worker（Zero-API-Overhead Pass-Through Shell SW）
// 導覽頁採 Network-First（弱網 2.2s 快取保底），同源靜態殼層採 Stale-While-Revalidate，所有外部 API 100% 原生直通不干預
const CACHE_NAME = 'date-map-shell-v148';
const NAV_NETWORK_TIMEOUT_MS = 2200;

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/tokens.css',
  './css/tailwind.css',
  './css/theme.css',
  './css/components.css',
  './js/icons.js',
  './js/physics.js',
  './js/vendor-glass-engine.js',
  './js/vendor-dom-snapshot.js',
  './js/vendor-glass-controls.js',
  './js/glass-lens.js',
  './js/glass-switch.js',
  './js/glass-popup.js',
  './js/liquid-glass.js',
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

  // 1. 頁面導覽（index.html）：Network-First ＋ 2.2s 弱網逾時快取保底（部署即生效，捷運／弱網絕不白屏，且以 ignoreSearch 保護 share_target 與 ?room=）
  if (req.mode === 'navigate') {
    event.respondWith(
      new Promise((resolve) => {
        let settled = false;
        const finish = (res) => {
          if (settled) return;
          settled = true;
          resolve(res);
        };
        const timer = setTimeout(() => {
          caches.match('./index.html', { ignoreSearch: true }).then((cached) => {
            if (cached) finish(cached);
          }).catch(() => {});
        }, NAV_NETWORK_TIMEOUT_MS);

        fetch(req)
          .then((networkRes) => {
            clearTimeout(timer);
            if (networkRes && networkRes.ok && networkRes.type === 'basic') {
              const clone = networkRes.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', clone)).catch(() => {});
            }
            finish(networkRes);
          })
          .catch(() => {
            clearTimeout(timer);
            caches.match(req, { ignoreSearch: true })
              .then((cached) => cached || caches.match('./index.html', { ignoreSearch: true }))
              .then((fallback) => finish(fallback || Response.error()));
          });
      })
    );
    return;
  }

  // 2. 同源靜態殼層（CSS / JS / Icons / Manifest）：Stale-While-Revalidate（秒開零延遲，背景靜默更新）
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkUpdate = fetch(req)
        .then((networkRes) => {
          if (networkRes && networkRes.ok && networkRes.type === 'basic') {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
          }
          return networkRes;
        })
        .catch(() => cached || Response.error());

      return cached || networkUpdate;
    })
  );
});

// ============================================================
// 雙人即時推播接收（push）與點開直達（notificationclick）
// ============================================================

self.addEventListener('push', (event) => {
  let data = {};
  if (event && event.data) {
    try {
      data = event.data.json() || {};
    } catch {
      try {
        data = { body: event.data.text() };
      } catch {
        data = {};
      }
    }
  }

  const roomId = String(data.roomId || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const spotId = String(data.spotId || '').trim();
  const title = String(data.title || '約會地圖').trim() || '約會地圖';
  const body = String(data.body || '行程有新的更新').trim();
  const tag = String(data.tag || (roomId ? `date-map-room-${roomId}` : 'date-map-update'));
  const badgeCount = Math.max(1, Math.min(99, Number(data.badgeCount) || 1));

  const params = new URLSearchParams();
  if (roomId) params.set('room', roomId);
  if (spotId) params.set('spot', spotId);
  const qs = params.toString();
  const targetUrl = `./${qs ? `?${qs}` : ''}`;

  const tasks = [
    self.registration.showNotification(title, {
      body,
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      tag,
      renotify: false,
      data: { roomId, spotId, url: targetUrl }
    })
  ];

  if (self.registration && typeof self.registration.setAppBadge === 'function') {
    tasks.push(self.registration.setAppBadge(badgeCount).catch(() => {}));
  } else if (typeof navigator !== 'undefined' && typeof navigator.setAppBadge === 'function') {
    tasks.push(navigator.setAppBadge(badgeCount).catch(() => {}));
  }

  event.waitUntil(Promise.allSettled(tasks));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const payload = (event.notification && event.notification.data) || {};
  const roomId = String(payload.roomId || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const spotId = String(payload.spotId || '').trim();
  const targetPath = typeof payload.url === 'string' && payload.url ? payload.url : './';
  const targetFullUrl = new URL(targetPath, self.registration.scope).href;

  event.waitUntil((async () => {
    try {
      if (self.registration && typeof self.registration.clearAppBadge === 'function') {
        await self.registration.clearAppBadge();
      } else if (typeof navigator !== 'undefined' && typeof navigator.clearAppBadge === 'function') {
        await navigator.clearAppBadge();
      }
    } catch {}

    const windowClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    });

    const appClient = windowClients.find((client) => {
      try {
        return new URL(client.url).origin === self.location.origin;
      } catch {
        return false;
      }
    });

    if (appClient) {
      try {
        await appClient.focus();
      } catch {}
      if (roomId || spotId) {
        try {
          appClient.postMessage({
            type: 'DATE_MAP_PUSH_NAVIGATE',
            roomId,
            spotId
          });
          return;
        } catch {}
      }
      if (typeof appClient.navigate === 'function') {
        try {
          await appClient.navigate(targetFullUrl);
          return;
        } catch {}
      }
      return;
    }

    if (typeof self.clients.openWindow === 'function') {
      await self.clients.openWindow(targetFullUrl);
    }
  })());
});
