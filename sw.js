const CACHE = 'duskline-shell-v148';
const SHELL = [
  './index.html',
  './privacy.html',
  './terms.html',
  './licenses.html',
  './LICENSE',
  './assets/icons/LUCIDE-LICENSE.txt',
  './assets/vendor/maplibre-gl/LICENSE.txt',
  './src/js/data/legal/packs/en.json',
  './assets/world-land.svg',
  './assets/sky-clouds.webp',
  './assets/sky-broken.webp',
  './assets/sky-cirrus.webp',
  './assets/sky-storm.webp',
  './assets/sky-mist.webp',
  './assets/WORLD-MAP-LICENSE.txt',
  './manifest.webmanifest',
  './assets/fonts/public-sans-latin.woff2',
  './assets/fonts/public-sans-latin-ext.woff2',
  './assets/fonts/public-sans-vietnamese.woff2',
  './assets/fonts/OFL.txt',
  './assets/duskline-icon-maskable-192.png',
  './assets/duskline-icon-maskable-512.png',
  './favicon.ico',
  './favicon.png',
  './assets/duskline-icon-192.png',
  './assets/duskline-icon-512.png',
  './assets/duskline-icon-maskable.svg',
  './src/css/tokens.css',
  './src/css/icons.css',
  './src/css/chrome.css',
  './src/css/weather.css',
  './src/css/legal.css',
  './src/css/motion.css',
  './src/css/responsive.css',
  './src/css/motion-levels.css',
  './src/css/tools-miniapp.css',
  './src/css/weather-app.css',
  './src/css/weather-map.css',
  './src/css/duskline.css',
  './src/css/weather-product.css',
  './src/css/weather-interactions.css',
  './src/css/weather-shell.css',
  './src/js/app.js',
  './src/js/boot.js',
  './src/js/sw-register.js',
  './src/js/data/weather-locale-registry.js',
  './src/js/data/weather-locale-loader.js',
  './src/js/data/legal/registry.js',
  './src/js/data/legal-i18n.js',
  './src/js/legal.js',
  './src/js/data/dest-weather-cities.js',
  './src/js/core/loading.js',
  './src/js/core/env.js',
  './src/js/core/wx-math.js',
  './src/js/core/runtime.js',
  './src/js/duskline-controls.js',
  './src/js/features/weather/ns.js',
  './src/js/features/weather/modal.js',
  './src/js/features/weather/aqi-math.js',
  './src/js/features/weather/aqi.js',
  './src/js/features/weather/planning.js',
  './assets/vendor/suncalc/suncalc.js',
  './assets/vendor/suncalc/LICENSE.txt',
  './src/js/features/weather/atmosphere.js',
  './src/js/features/weather/sky.js',
  './src/js/features/weather/explore.js',
  './src/js/features/weather/charts.js',
  './src/js/features/weather/forecast-sheet.js',
  './src/js/features/weather/map.js',
  './assets/weather-map-transparent.svg',
  './src/js/features/weather/alerts.js',
  './src/js/features/weather/search-places.js',
  './src/js/features/weather/network-policy.js',
  './src/js/features/weather/haptics.js',
  './src/js/features/weather/push-notifications.js',
  './src/js/features/weather/data.js',
  './src/js/features/weather/city-refresh.js',
  './src/js/features/weather/snapshots.js',
  './src/js/features/weather/navigation.js',
  './src/js/features/weather/product.js',
  './src/js/features/weather/primary-alerts.js',
  './src/js/features/weather/shell.js',
  './src/js/features/weather/app.js'
];

// A followed host redirect carries internal URL-list metadata. WebKit rejects
// that response for a navigation with redirect mode "manual", including a reload
// after controllerchange. Rebuild it both at install and at the response boundary.
function navigationResponse(response) {
  if (!response || response.type === 'error' || response.type === 'opaque') return response;
  return new Response(response.body, {
    status: response.status, statusText: response.statusText, headers: response.headers
  });
}
const LOCALES = 'duskline-locales-v97';
const LOCALE_LIMIT = 8; // Four recently used languages, weather + legal packs.
function isLocale(url) {
  // The cached weather registry already provides English.
  return !url.pathname.endsWith('/weather-packs/en.json') &&
    /\/src\/js\/data\/(?:weather-packs|legal\/packs)\/[a-zA-Z-]+\.json$/.test(url.pathname);
}
// Refresh only previously used packs, before activation removes old caches.
// A failed/partial deployment leaves the old worker and its offline packs usable.
async function refreshUsedLocales() {
  const urls = new Set();
  for (const name of await caches.keys()) {
    if (!name.startsWith('duskline-locales-') || name === LOCALES) continue;
    for (const request of await (await caches.open(name)).keys()) {
      const url = new URL(request.url);
      if (url.origin === self.location.origin && isLocale(url)) urls.add(url.origin + url.pathname);
    }
  }
  const target = await caches.open(LOCALES);
  await Promise.all(Array.from(urls).slice(-LOCALE_LIMIT).map(async url => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(new Request(url, {cache:'reload',signal:controller.signal}));
      if (!response.ok) throw new Error('Locale upgrade failed: ' + url);
      await target.put(url, response);
    } finally { clearTimeout(timer); }
  }));
  const keys = await target.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - LOCALE_LIMIT)).map(key => target.delete(key)));
}
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then(async (cache) => {
    await Promise.all(SHELL.map(async (path) => {
      const response = await fetch(new Request(new URL(path, self.location.href), {cache: 'reload'}));
      if (!response.ok) throw new Error('Shell install failed: ' + path);
      await cache.put(path, navigationResponse(response));
    }));
    await refreshUsedLocales();
  }));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => (key.startsWith('duskline-shell-') && key !== CACHE) || (key.startsWith('duskline-locales-') && key !== LOCALES)).map((key) => caches.delete(key))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'ACTIVATE_UPDATE') self.skipWaiting();
  if (event.data && event.data.type === 'CACHE_LOCALE' && /^[a-z]{2}(?:-[A-Za-z]{2})?$/.test(event.data.code)) {
    const folder = event.data.legal ? 'legal/packs/' : 'weather-packs/';
    const url = new URL('./src/js/data/' + folder + event.data.code + '.json', self.location.href);
    if (!isLocale(url)) return;
    event.waitUntil(caches.open(LOCALES).then(async cache => {
      if (await cache.match(url) || await (await caches.open(CACHE)).match(url)) return;
      const response = await fetch(url);
      if (response.ok) {
        await cache.put(url, response);
        const keys = await cache.keys();
        await Promise.all(keys.slice(0, Math.max(0, keys.length - LOCALE_LIMIT)).map(key => cache.delete(key)));
      }
    }).catch(() => {}));
  }
});

// Push contents are untrusted provider data. Notification links stay in this app.
function pushUrl(value) {
  const base=new URL('./',self.registration.scope),url=new URL(typeof value==='string'?value:'./',base);
  if(url.origin!==base.origin || ![base.pathname,base.pathname+'index.html'].includes(url.pathname))return base.href;
  return url.href;
}
self.addEventListener('push',event=>{
  let data={};try{const value=event.data?.json();if(value&&typeof value==='object')data=value;}catch{}
  const info=data.data&&typeof data.data==='object'?data.data:{};
  const expired=Number.isFinite(info.expiresAt)&&info.expiresAt<=Date.now();
  let url;try{url=pushUrl(info.url);}catch{url=self.registration.scope;}
  event.waitUntil(self.registration.showNotification(String(data.title||'duskline').slice(0,180),{
    body:expired?'This warning has expired. Open duskline for current alerts.':String(data.body||'').slice(0,500),
    tag:String(data.tag||'duskline-alert').slice(0,200),renotify:false,
    icon:'./assets/duskline-icon-192.png',badge:'./assets/duskline-icon-192.png',
    data:{...info,url,expired}
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    let url;try{url=pushUrl(event.notification.data?.url);}catch{url=self.registration.scope;}
    const windows=await clients.matchAll({type:'window',includeUncontrolled:true});
    windows.sort((a,b)=>Number(b.visibilityState==='visible')-Number(a.visibilityState==='visible'));
    for(const client of windows){
      if(new URL(client.url).origin!==new URL(url).origin)continue;
      try{if(!event.notification.data?.test)await client.navigate(url);await client.focus();return;}catch{}
    }
    if(clients.openWindow)await clients.openWindow(url);
  })());
});
self.addEventListener('pushsubscriptionchange',event=>{
  // Permission and installation identity belong to the foreground app. Keep
  // the pending intent there; don't create an ownerless background subscription.
  event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(windows=>Promise.all(windows.map(client=>client.postMessage({type:'PUSH_SUBSCRIPTION_CHANGED'})))));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  const navigation = request.mode === 'navigate' || request.destination === 'document';
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (isLocale(url)) {
      const localeCache = await caches.open(LOCALES);
      const cached = await localeCache.match(request, {ignoreSearch: true});
      if (cached) return cached;
      const english = await cache.match(request, {ignoreSearch: true});
      if (english) return english;
      const response = await fetch(request);
      if (response.ok) {
        await localeCache.put(url.origin + url.pathname, response.clone());
        const keys = await localeCache.keys();
        await Promise.all(keys.slice(0, Math.max(0, keys.length - LOCALE_LIMIT)).map(key => localeCache.delete(key)));
      }
      return response;
    }
    if (!navigation) {
      const cached = await cache.match(request, {ignoreSearch: true});
      if (cached) return cached;
      return fetch(request);
    }
    // Keep the installed shell coherent; support Pages' extensionless legal URLs.
    const path = url.pathname.endsWith('/') ? './index.html' :
      /\/(privacy|terms|licenses)$/.test(url.pathname) ? url.pathname + '.html' : url.pathname;
    const cached = await cache.match(path, {ignoreSearch: true});
    if (cached) return navigationResponse(cached);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      return navigationResponse(await fetch(request, {signal: controller.signal}));
    } catch (error) {
      return navigationResponse(await cache.match('./index.html')) || Response.error();
    } finally { clearTimeout(timer); }
  })());
});
