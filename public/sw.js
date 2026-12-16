const CACHE_NAME = "mision-guia-y-scout-cr-offline-v20";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function isValidHeavyResponse(resp, pathname) {
  if (!resp || resp.status !== 200) return false;
  const contentType = (resp.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("text/html")) return false;
  const contentLength = resp.headers.get("content-length");
  if (
    (pathname.endsWith(".glb") || pathname.endsWith(".wasm")) &&
    contentLength !== null &&
    Number(contentLength) < 1024
  ) {
    return false;
  }
  return true;
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || event.request.method !== "GET") return;

  // Heavy static assets (.glb, .wasm, Vite hashed bundles): cache-first for instant load & offline play
  const isHeavyStatic =
    url.pathname.includes("/assets/") || url.pathname.includes("/draco/");
  if (isHeavyStatic) {
    event.respondWith(
      caches.match(event.request, { ignoreSearch: true }).then((cached) => {
        if (cached && isValidHeavyResponse(cached, url.pathname)) {
          return cached;
        }
        return fetch(event.request).then((resp) => {
          if (isValidHeavyResponse(resp, url.pathname)) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return resp;
        });
      })
    );
    return;
  }

  // App shell (HTML/manifest): network-first when online, fallback to cache when offline
  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.status === 200) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return resp;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
