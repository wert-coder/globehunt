/* GlobeHunt service worker — full offline app shell. */
const VERSION = "globehunt-v1.0.16";
const SHELL = [
  "./",
  "./styles.css",
  "./manifest.webmanifest",
  "./vendor/d3.v7.min.js",
  "./data/globe-data.js",
  "./js/core.js",
  "./js/globe.js",
  "./js/ui.js",
  "./js/game.js",
  "./fonts/TwemojiCountryFlags.woff2",
  "./icons/favicon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/sw.js")) return;

  if (request.mode === "navigate") {
    const network = fetch(request).then((response) => {
      // Never store a redirected response as the app shell. Cloudflare Pages
      // redirects /index.html to /, and a redirected response cannot reliably
      // satisfy a later offline navigation.
      if (response && response.ok && !response.redirected) {
        const copy = response.clone();
        return caches
          .open(VERSION)
          .then((cache) => cache.put("./", copy))
          .catch(() => {})
          .then(() => response);
      }
      return response;
    });
    event.waitUntil(network.catch(() => {}));
    event.respondWith(
      network.catch(() => caches.match("./", { ignoreSearch: true }))
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === "basic" && !response.redirected) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);
    })
  );
});
