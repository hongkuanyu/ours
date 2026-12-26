const CACHE_NAME = 'ours-supper-v50';
const APP_SHELL = [
  './time.js', './time.css', './node_modules/qrcode-generator/dist/qrcode.js', './pairing.js',
  './', './index.html', './styles.css', './third-pass.css', './life-tools.css', './app-shell.css', './liquid-dock.css', './together-plus.css', './relationship-log.css', './cloud-sync.css', './notification-center.css', './app.js', './config.js', './cloud-config.js',
  './manifest.webmanifest', './menu-extra.js', './store.js', './profile.js', './features.js', './second-pass.js', './third-pass.js', './life-tools.js', './liquid-dock.js', './app-shell.js', './together-plus.js', './relationship-log.js', './cloud-sync.js', './notification-center.js', './assets/icon.svg', './assets/icon-maskable.svg', './assets/pig-icon.jpg', './assets/icon-192.png', './assets/icon-512.png', './assets/icon-maskable-512.png', './assets/apple-touch-icon.png', './assets/favicon-32.png',
  './ours.css', './home.css', './home.js', './assets/herb.svg', './assets/shore-small.webp', './assets/shore.webp', './assets/dish-custom.svg',
  './assets/menu/scallop.webp', './assets/menu/pasta.webp', './assets/menu/soup.webp', './assets/menu/beef.webp', './assets/menu/dessert.webp', './assets/menu/drink.webp', './assets/menu/shrimp.webp', './assets/menu/pork.webp', './assets/menu/risotto.webp', './assets/menu/noodles.webp', './assets/menu/mapo.webp', './assets/menu/fish.webp', './assets/menu/vegetables.webp', './assets/menu/fries.webp', './assets/menu/matcha.webp', './assets/menu/mango.webp', './assets/menu/peach.webp', './assets/menu/mulled-wine.webp',
  './assets/photo-01.svg', './assets/photo-02.svg', './assets/photo-03.svg', './assets/photo-04.svg'
];

// The build versions this cache with the content of the entire release.
// Keep the start page available even when a food illustration cannot download.
const onDemand = url => url.includes('/assets/menu/') || url.endsWith('/shore.webp');
const known = new Set(APP_SHELL.map(path => new URL(path,self.registration.scope).href));
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(APP_SHELL.filter(path => path !== './' && !onDemand(path))
      .map(path => new Request(path, {cache:'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('ours-supper-') && name !== CACHE_NAME)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!url.href.startsWith(self.registration.scope)) return;
  const navigation = request.mode === 'navigate';
  if (!navigation && !known.has(url.href)) return;
  // Only explicitly bundled app resources are cached, never account/API responses.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(navigation ? './index.html' : request);
    if (cached) return cached;
    const response = await fetch(request);
    if (!navigation && response.ok && !response.redirected) {
      try { await cache.put(request, response.clone()); } catch { /* Storage full: still serve the image. */ }
    }
    return response;
  })());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const eventId = String(payload.eventId || '').slice(0, 80);
  const category = String(payload.category || 'system').slice(0, 30);
  const targetRoute = String(payload.targetRoute || 'today').replace(/[^a-z0-9_-]/gi, '').slice(0, 30) || 'today';
  const targetAnchor = String(payload.targetAnchor || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 80);
  const title = String(payload.title || 'OURS 有一条新动态').slice(0, 80);
  const body = String(payload.body || '打开 App 查看这次更新。').slice(0, 160);
  const params = new URLSearchParams({ push_event: eventId, push_route: targetRoute, push_anchor: targetAnchor });
  const url = `./?${params.toString()}#/${targetRoute}${targetAnchor ? `/${targetAnchor}` : ''}`;
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: './assets/icon-192.png',
    badge: './assets/favicon-32.png',
    tag: eventId ? `ours-${eventId}` : `ours-${category}`,
    renotify: false,
    data: { eventId, route: targetRoute, anchor: targetAnchor, url },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = new URL(data.url || './#/today', self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      client.postMessage({
        type: 'OURS_NOTIFICATION_CLICK',
        eventId: data.eventId || '',
        route: data.route || 'today',
        anchor: data.anchor || '',
      });
      if ('focus' in client) {
        await client.focus();
        return;
      }
    }
    await self.clients.openWindow(targetUrl);
  })());
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    windows.forEach((client) => client.postMessage({ type: 'OURS_PUSH_SUBSCRIPTION_CHANGED' }));
  })());
});
