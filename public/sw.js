const CACHE = 'corridas-de-rua-v23';
const ASSETS = [
  '/',
  '/index.html',
  '/privacidade.html',
  '/manifest.webmanifest',
  '/sounds/notification-alert.wav',
  '/icons/app-logo-192.png',
  '/icons/app-logo-512.png',
  '/icons/app-logo-maskable-512.png',
  '/icons/apple-touch-icon-180.png',
  '/icons/favicon-32.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.allSettled(ASSETS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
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
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  // Ignore non-http(s), cross-origin, and API calls
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  const accept = event.request.headers.get('accept') || '';
  const isHtmlRequest = event.request.mode === 'navigate' || accept.includes('text/html');
  const isManifest = url.pathname === '/manifest.webmanifest';

  // Network-first for HTML and Web App Manifest so updates & new icons appear immediately when online
  if (isHtmlRequest || isManifest) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request).then((cached) => cached || (isHtmlRequest ? caches.match('/index.html') : undefined)))
    );
    return;
  }

  // Stale-while-revalidate for static assets (icons, JS, CSS)
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

// Safe relative path guard to prevent unexpected redirects from notification payloads
function sanitizeNotificationUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return '/';
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  return '/';
}

// Web Push event: display dynamic notification with app branding icon
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Corridas de Rua',
    body: 'Você tem uma atualização no seu diário de treinos.',
    tag: 'corridas-de-rua-push',
    url: '/',
    icon: '/icons/app-logo-192.png',
    badge: '/icons/favicon-32.png',
    renotify: false,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.title === 'string' && parsed.title.trim()) payload.title = parsed.title.trim();
        if (typeof parsed.body === 'string' && parsed.body.trim()) payload.body = parsed.body.trim();
        if (typeof parsed.tag === 'string' && parsed.tag.trim()) payload.tag = parsed.tag.trim();
        if (typeof parsed.url === 'string') payload.url = sanitizeNotificationUrl(parsed.url);
        if (typeof parsed.icon === 'string' && parsed.icon.startsWith('/')) payload.icon = parsed.icon;
        if (typeof parsed.badge === 'string' && parsed.badge.startsWith('/')) payload.badge = parsed.badge;
        payload.renotify = Boolean(parsed.renotify);
      }
    } catch {
      const text = event.data.text();
      if (text && text.trim()) payload.body = text.trim();
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon,
      badge: payload.badge,
      tag: payload.tag,
      renotify: payload.renotify,
      sound: '/sounds/notification-alert.wav',
      vibrate: [120, 60, 120],
      data: { url: sanitizeNotificationUrl(payload.url) },
    })
  );
});

// Notification click event: focus open PWA window or open app root URL
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = sanitizeNotificationUrl(event.notification.data && event.notification.data.url);

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === self.location.origin && 'focus' in client) {
            return client.focus().then((focused) => {
              if (focused && 'navigate' in focused && clientUrl.pathname !== targetUrl && targetUrl !== '/') {
                return focused.navigate(targetUrl);
              }
              return focused;
            });
          }
        } catch {
          // Ignore malformed client URL
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

