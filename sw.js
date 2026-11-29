// FinTrack service worker: cache-first for the app shell. The app is
// fully static and runs offline by design; this makes installs work
// without network and enables "install to home screen".

const CACHE = "fintrack-v1";
const SHELL = [
  ".",
  "index.html",
  "styles.css",
  "manifest.webmanifest",
  "js/app.js",
  "js/chart.js",
  "js/listorder.js",
  "js/projection.js",
  "js/sorting.js",
  "js/storage.js",
  "js/tabs.js",
  "js/toast.js",
  "js/utils.js",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-192.png",
  "icons/icon-maskable-512.png",
  "icons/apple-touch-icon.png"
];

self.addEventListener("install", () => {
  self.skipWaiting();
  return caches.open(CACHE).then(cache => cache.addAll(SHELL));
});

self.addEventListener("activate", event => {
  event.waitUntil(clients.claim());
});

self.addEventListener("fetch", event => {
  // Cache-first, falling back to network for anything not precached.
  event.respondWith(
    caches.match(event.request).then(cached => {
      if (cached) return cached;
      return fetch(event.request).then(resp => {
        // Cache new same-origin GET responses (e.g. fetched icons).
        if (resp.ok && event.request.method === "GET" &&
            new URL(event.request.url).origin === self.location.origin) {
          const copy = resp.clone();
          event.waitUntil(caches.open(CACHE).then(c => c.put(event.request, copy)));
        }
        return resp;
      });
    })
  );
});
