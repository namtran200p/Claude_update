// Service worker: only keeps static files, never data or pages.
//
// - Pages (navigations), /api/*, /auth/*, the manifest and this file are never
//   touched, so logins and live data always come from the server.
// - Files in /assets/ carry a content hash in their name (index-AbC12xYz.js):
//   a changed file gets a new name, so they are served cache-first, forever.
// - Other static files (icons, login backgrounds, fonts, install-page images)
//   keep the same name when edited, so they are served from the cache at once
//   and refreshed in the background (stale-while-revalidate): an edited file
//   shows up on the next visit instead of being stuck.
//
// Bump CACHE_NAME whenever this logic changes; old caches are deleted on
// activate.
const CACHE_NAME = "portfolio-manager-static-v2";
const PRECACHE_URLS = [
  "/favicon.svg",
  "/dragon.svg",
  "/__grok/icon-180.png",
  "/__grok/icon-192.png",
  "/__grok/icon-512.png",
];

// /assets/<name>-<8 char hash>.<ext>
const HASHED_ASSET = /^\/assets\/.+-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith("portfolio-manager-") && key !== CACHE_NAME,
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// Only complete, same-origin, shareable answers are stored.
function isCacheable(response) {
  if (!response || response.status !== 200 || response.type !== "basic") {
    return false;
  }
  const cacheControl = response.headers.get("cache-control") || "";
  return !/no-store|private/i.test(cacheControl);
}

function fetchAndStore(event, request) {
  return fetch(request).then((response) => {
    if (isCacheable(response)) {
      const copy = response.clone();
      event.waitUntil(
        caches
          .open(CACHE_NAME)
          .then((cache) => cache.put(request, copy))
          .catch(() => undefined),
      );
    }
    return response;
  });
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  // A partial (range) answer cannot be stored as a whole file.
  if (request.headers.has("range")) return;

  const url = new URL(request.url);
  if (
    url.origin !== self.location.origin ||
    request.mode === "navigate" ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    url.pathname === "/sw.js" ||
    url.pathname === "/__grok/manifest.webmanifest" ||
    url.pathname === "/__grok/manifest.json"
  ) {
    return;
  }

  if (HASHED_ASSET.test(url.pathname)) {
    // Cache-first: the name changes whenever the content changes.
    event.respondWith(
      caches
        .match(request)
        .then((cached) => cached || fetchAndStore(event, request)),
    );
    return;
  }

  const isStatic =
    request.destination === "script" ||
    request.destination === "style" ||
    request.destination === "image" ||
    request.destination === "font";
  if (!isStatic) return;

  // Same name can hold new content: answer from cache, refresh behind it.
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetchAndStore(event, request);
      if (cached) {
        event.waitUntil(network.catch(() => undefined));
        return cached;
      }
      return network;
    }),
  );
});
