const CACHE_NAME = "mision-guia-y-scout-cr-offline-v2";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./data.js",
  "./minigames.js",
  "./app.js",
  "./manifest.json",
  "./icon.svg",
  "./vendor/three.module.js",
  "./vendor/OBJLoader.js",
  "./assets/el_bosque_terraprinter.com.obj",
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

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // Never cache live multiplayer API calls
  if (url.pathname.startsWith("/api/")) return;

  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((resp) => {
          if (resp && resp.status === 200 && event.request.method === "GET") {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return resp;
        })
        .catch(() => cached);
    })
  );
});
