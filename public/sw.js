const CACHE_NAME = "mision-guia-y-scout-cr-offline-v17";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./data.js",
  "./minigames.js",
  "./community.js",
  "./zone_challenges.js",
  "./audio.js",
  "./app.js",
  "./src/config/constants.js",
  "./src/world/geometry.js",
  "./src/world/worldHorizon.js",
  "./src/world/cameraController.js",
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
  if (url.pathname.startsWith("/api/") || event.request.method !== "GET") return;

  // Heavy static assets (.obj & vendor Three.js): cache-first for instant load & offline bus play
  const isHeavyStatic = url.pathname.includes("/assets/") || url.pathname.includes("/vendor/");
  if (isHeavyStatic) {
    event.respondWith(
      caches.match(event.request, { ignoreSearch: true }).then((cached) =>
        cached || fetch(event.request).then((resp) => {
          if (resp && resp.status === 200) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return resp;
        })
      )
    );
    return;
  }

  // App shell (HTML/CSS/JS): network-first when online so updates appear immediately, fallback to cache when offline!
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
