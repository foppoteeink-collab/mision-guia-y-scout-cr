const CACHE_NAME = "mision-guia-y-scout-cr-offline-v23";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
      .catch(() => {})
  );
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
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/src/") ||
    url.pathname.startsWith("/@") ||
    event.request.method !== "GET"
  ) {
    return;
  }

  const lowerPath = url.pathname.toLowerCase();
  const isBinaryAsset = lowerPath.endsWith(".glb") || lowerPath.endsWith(".wasm");
  const isCacheBust = url.searchParams.has("v") || url.searchParams.has("t");

  // Only heavy immutable binary assets (.glb, .wasm) use cache-first (and bypass cache on explicit ?v=/?t= retries)
  if (isBinaryAsset && !isCacheBust) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached && isValidHeavyResponse(cached, lowerPath)) {
          return cached;
        }
        return fetch(event.request).then((resp) => {
          if (isValidHeavyResponse(resp, lowerPath)) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
          }
          return resp;
        });
      })
    );
    return;
  }

  // App shell & Vite JS/CSS bundles: always network-first so preview/deploys never serve stale mismatched chunks
  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.status === 200) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return resp;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: isCacheBust ? false : true }))
  );
});
