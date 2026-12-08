// تخزين مؤقت لواجهة التطبيق فقط؛ طلبات Claude API لا تُخزَّن أبداً.
const CACHE = 'khutba-hishamiya-v46';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './fonts/Arabswell.ttf',
  './app.js',
  './lib/khutba.js',
  './lib/gdocs.js',
  './lib/format.js',
  './lib/providers.js',
  './lib/docx.js',
  './lib/topics.js',
  './lib/rules.js',
  './lib/sensitive.js',
  './lib/summary.js',
  './data/khutbas.json',
  './lib/style-guide.js',
  './lib/hints.js',
  './manifest.webmanifest',
  './icon.svg',
  './vendor/mammoth.browser.min.js',
];

self.addEventListener('install', (event) => {
  // خطب الإمام (data/khutbas.json) غير موجودة في النشر العام؛ لا يجوز أن يفشل التثبيت بسببها.
  const required = SHELL.filter((u) => !u.includes('khutbas.json'));
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(required)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put(event.request, res.clone()));
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
