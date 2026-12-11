// FinTrack service worker: network-first for navigations (so updates
// arrive), cache-first for the app shell assets (offline by design).
// Bump CACHE on every release; old caches are removed on activate.
// The app is fully static and runs offline; this makes installs work
// without network and enables "install to home screen".

const CACHE = "fintrack-v5";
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
  "js/version.js",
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
  event.waitUntil(
    caches.keys()
      .then(keys =>
        Promise.all(
          keys.filter(k => k !== CACHE).map(k => caches.delete(k))
        )
      )
      .then(() => clients.claim())
  );
});

self.addEventListener("fetch", event => {
  // Navigations: try the network first so the user gets new content;
  // fall back to the cached page when offline. A fresh response also
  // updates the cached copy, keeping the offline fallback current.
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request)
        .then(resp => {
          if (resp.ok) {
            const copy = resp.clone();
            event.waitUntil(
              caches.open(CACHE).then(c => c.put("index.html", copy))
            );
          }
          return resp;
        })
        .catch(() => caches.match("index.html"))
    );
    return;
  }

  // Everything else: cache-first, falling back to the network for
  // anything not precached.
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
