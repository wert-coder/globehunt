/* GlobeHunt service worker — full offline app shell. */
const CACHE_PREFIX = "globehunt-";
const VERSION = "globehunt-v1.2.4";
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

// The shell is only the start page. Other same-origin documents (404.html,
// LICENSE, README, a renamed project page) must never replace the cached app.
const SCOPE = new URL(self.registration.scope);
const SHELL_PATHS = new Set([SCOPE.pathname, `${SCOPE.pathname}index.html`]);

function isShellNavigation(url) {
  return url.origin === self.location.origin && SHELL_PATHS.has(url.pathname);
}

function isHtml(response) {
  return (response.headers.get("content-type") || "").includes("text/html");
}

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
      // Cache Storage is shared by every app on the origin (for example
      // username.github.io). Only remove this app's older caches.
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== VERSION)
            .map((key) => caches.delete(key))
        )
      )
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
    const shell = isShellNavigation(url);
    const network = fetch(request).then((response) => {
      // Never store a redirected response as the app shell. Cloudflare Pages
      // redirects /index.html to /, and a redirected response cannot reliably
      // satisfy a later offline navigation.
      if (shell && response && response.ok && !response.redirected && isHtml(response)) {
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
      shell
        ? network.catch(() => caches.match("./", { ignoreSearch: true }))
        : network.catch(
            () =>
              new Response("This page is not available offline.", {
                status: 503,
                headers: { "Content-Type": "text/plain; charset=utf-8" },
              })
          )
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
