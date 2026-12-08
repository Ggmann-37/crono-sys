const CACHE_NAME = 'crono-sys-pwa-app-v6';
const OFFLINE_URL = new URL('../offline.html', self.location).href;
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  '../index.html',
  '../offline.html',
  '../css/styles.css',
  '../js/app.js',
  '../js/calendar-view.js',
  '../js/product-tour.js',
  '../js/excel-parser.js',
  '../js/scheduler.js',
  '../js/supabase-client.js',
  '../assets/logo.svg',
  '../assets/favicon.svg',
  '../assets/icon-192.png',
  '../assets/icon-512.png',
  '../plantilla_ejemplo.csv'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys
        .filter((key) => key.startsWith('crono-sys-pwa-app-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  if (url.origin.includes('supabase.co')) return;

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const responseToCache = response.clone();
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache))
            );
          }
          return response;
        })
        .catch(async () => (
          await caches.match(event.request) || await caches.match(OFFLINE_URL)
        ))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) return cachedResponse;
      return fetch(event.request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const responseToCache = response.clone();
          event.waitUntil(
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseToCache))
          );
        }
        return response;
      });
    })
  );
});
