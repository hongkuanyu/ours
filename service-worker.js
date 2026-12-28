const CACHE_NAME = 'ours-supper-v51';
const APP_SHELL = [
  './time.js', './time.css', './node_modules/qrcode-generator/dist/qrcode.js', './pairing.js',
  './', './index.html', './styles.css', './third-pass.css', './life-tools.css', './app-shell.css', './liquid-dock.css', './together-plus.css', './relationship-log.css', './cloud-sync.css', './notification-center.css', './app.js', './config.js', './cloud-config.js',
  './manifest.webmanifest', './menu-extra.js', './store.js', './profile.js', './features.js', './second-pass.js', './third-pass.js', './life-tools.js', './liquid-dock.js', './app-shell.js', './together-plus.js', './relationship-log.js', './cloud-sync.js', './notification-center.js', './assets/icon.svg', './assets/icon-maskable.svg', './assets/pig-icon.jpg', './assets/icon-192.png', './assets/icon-512.png', './assets/icon-maskable-512.png', './assets/apple-touch-icon.png', './assets/favicon-32.png',
  './ours.css', './home.css', './home.js', './assets/herb.svg', './assets/shore-small.webp', './assets/shore.webp', './assets/dish-custom.svg',
  './assets/menu/scallop.webp', './assets/menu/pasta.webp', './assets/menu/soup.webp', './assets/menu/beef.webp', './assets/menu/dessert.webp', './assets/menu/drink.webp', './assets/menu/shrimp.webp', './assets/menu/pork.webp', './assets/menu/risotto.webp', './assets/menu/noodles.webp', './assets/menu/mapo.webp', './assets/menu/fish.webp', './assets/menu/vegetables.webp', './assets/menu/fries.webp', './assets/menu/matcha.webp', './assets/menu/mango.webp', './assets/menu/peach.webp', './assets/menu/mulled-wine.webp',
  './assets/photo-01.svg', './assets/photo-02.svg', './assets/photo-03.svg', './assets/photo-04.svg'
];

// Keep the shell atomic. A failed optional image must never block first use.
const scope = self.registration.scope;
const release = CACHE_NAME + ':' + scope;
const urlFor = path => new URL(path, scope).href;
const optional = path => path.includes('/assets/menu/') || path.endsWith('/shore.webp');
const known = new Set(APP_SHELL.filter(path => path !== './').map(urlFor));
const images = APP_SHELL.filter(optional).map(urlFor);
const core = APP_SHELL.filter(path => path !== './' && !optional(path)).map(urlFor);

async function missingFiles(cache) {
  const saved = new Set((await cache.keys()).map(request => request.url));
  return { required: core.filter(url => !saved.has(url)), images: images.filter(url => !saved.has(url)) };
}

async function prepareFiles(cache, missing) {
  const reload = url => new Request(url, {cache: 'reload', credentials: 'same-origin'});
  if (missing.required.length) await cache.addAll(missing.required.map(reload));
  await Promise.allSettled(missing.images.map(url => cache.add(reload(url))));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(release);
    await prepareFiles(cache, { required: core, images });
    // Existing clients keep their version until the user accepts an update.
    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (!name.startsWith('ours-supper-') || name === release) continue;
      const legacy = /^ours-supper-(?:v\d+|[a-f0-9]{10})$/.test(name);
      if (name.endsWith(':' + scope) || (legacy && await (await caches.open(name)).match(urlFor('index.html')))) {
        await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (!event.source?.url?.startsWith(scope)) return;
  const type = event.data?.type;
  if (type === 'OURS_ACTIVATE') return event.waitUntil(self.skipWaiting());
  if (!['OURS_CACHE_STATUS','OURS_CACHE_RETRY'].includes(type) || !event.ports[0]) return;
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(release);
      if (type === 'OURS_CACHE_RETRY') await prepareFiles(cache, await missingFiles(cache));
      const missing = await missingFiles(cache);
      event.ports[0].postMessage({ ready: !missing.required.length, missing: missing.images.length });
    } catch {
      event.ports[0].postMessage({ ready: false });
    }
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!url.href.startsWith(scope)) return;
  const navigation = request.mode === 'navigate' && [scope, urlFor('index.html')].includes(url.origin + url.pathname);
  // Cache only explicit release files. Account, invite and API responses are never cached.
  if (!navigation && !known.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(release);
    const cached = await cache.match(navigation ? urlFor('index.html') : request);
    if (cached) return cached;
    const response = await fetch(request);
    if (!navigation && response.ok && !response.redirected && response.status === 200) {
      try { await cache.put(request, response.clone()); } catch { /* Still serve the file if storage is full. */ }
    }
    return response;
  })());
});

function safeTarget(route, anchor) {
  const targets = {
    today: [], memories: ['memories', 'daily', 'relationshipLog'],
    plans: ['schedule', 'wishes', 'sharedTodos'], life: ['menu','weeklyMenuCard','cooking'],
    us: ['ourHome','notificationSettings','cloudSync','appSiteFooter'],
  };
  if (!Object.prototype.hasOwnProperty.call(targets, route)) route = 'today';
  return { route, anchor: targets[route].includes(anchor) ? anchor : '' };
}

const appWindows = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
  .filter(client => client.url.startsWith(scope));

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data?.json() || {};
  } catch {
    payload = {};
  }
  const eventId = String(payload.eventId || '').slice(0, 80);
  const category = String(payload.category || 'system').slice(0, 30);
  const { route: targetRoute, anchor: targetAnchor } = safeTarget(payload.targetRoute, payload.targetAnchor);
  const title = String(payload.title || 'OURS 有一条新动态').slice(0, 80);
  const body = String(payload.body || '打开 App 查看这次更新。').slice(0, 160);
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: './assets/icon-192.png',
    badge: './assets/favicon-32.png',
    tag: eventId ? `ours-${eventId}` : `ours-${category}`,
    renotify: false,
    data: { eventId, route: targetRoute, anchor: targetAnchor },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const {route, anchor} = safeTarget(data.route, data.anchor);
  const params = new URLSearchParams({push_event: data.eventId || '', push_route: route, push_anchor: anchor});
  const targetUrl = urlFor('./?' + params + '#/' + route + (anchor ? '/' + anchor : ''));
  event.waitUntil((async () => {
    const windows = await appWindows();
    for (const client of windows) {
      client.postMessage({
        type: 'OURS_NOTIFICATION_CLICK',
        eventId: data.eventId || '',
        route, anchor,
      });
      if ('focus' in client) {
        try { await client.focus(); return; } catch { /* Try the next app window. */ }
      }
    }
    await self.clients.openWindow(targetUrl);
  })());
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const windows = await appWindows();
    windows.forEach((client) => client.postMessage({ type: 'OURS_PUSH_SUBSCRIPTION_CHANGED' }));
  })());
});
