const CACHE_NAME = "noel-enp1-v5";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css?v=5",
  "./app.js?v=5",
  "./manifest.webmanifest",
  "./data/catalog.json",
  "./data/phonetics.json",
  "./assets/icons/apple-touch-icon.png?v=5",
  "./assets/icons/icon-192.png?v=5",
  "./assets/icons/icon-512.png?v=5",
  "./assets/icons/favicon.png?v=5",
  "./assets/covers/01-nutcracker.jpg",
  "./assets/covers/02-vive-le-vent.jpg",
  "./assets/covers/03-enfant-tambour.jpg",
  "./assets/covers/04-je-veux.jpg",
  "./assets/covers/05-voila.jpg",
  "./assets/covers/06-la-vie-en-rose.jpg",
  "./assets/covers/07-ces-mots-stupides.jpg",
  "./assets/covers/08-de-noche.jpg",
  "./assets/covers/09-de-groovy.jpg",
  "./assets/covers/10-voyage-voyage.jpg",
  "./assets/covers/11-navidad-esquina.jpg",
  "./assets/covers/12-burrito-sabanero.jpg",
  "./data/lyrics/01-nutcracker.lrc",
  "./data/lyrics/02-vive-le-vent.lrc",
  "./data/lyrics/03-enfant-tambour.lrc",
  "./data/lyrics/04-je-veux.lrc",
  "./data/lyrics/05-voila.lrc",
  "./data/lyrics/06-la-vie-en-rose.lrc",
  "./data/lyrics/07-ces-mots-stupides.lrc",
  "./data/lyrics/08-de-noche.lrc",
  "./data/lyrics/10-voyage-voyage.lrc",
  "./data/lyrics/11-navidad-esquina.lrc",
  "./data/lyrics/12-burrito-sabanero.lrc",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        APP_SHELL.map((u) => cache.add(new Request(u, { cache: "reload" })))
      )
    )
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
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  // Heavy MP3/FLAC stems bypass SW CacheStorage to avoid iOS quota eviction (browser HTTP cache handles them)
  if (url.pathname.includes("/assets/audio/")) {
    return;
  }

  // Cache-first for lightweight covers and app icons
  if (url.pathname.includes("/assets/covers/") || url.pathname.includes("/assets/icons/")) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((resp) => {
          if (resp.ok && resp.status === 200) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return resp;
        });
      })
    );
    return;
  }

  // Network-first (bypassing HTTP disk cache) for HTML, CSS, JS, JSON, and LRC
  event.respondWith(
    fetch(event.request, { cache: "no-cache" })
      .then((resp) => {
        if (resp.ok && resp.status === 200) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
        }
        return resp;
      })
      .catch(async () => {
        const exact = await caches.match(event.request);
        if (exact) return exact;
        const relaxed = await caches.match(event.request, { ignoreSearch: true });
        if (relaxed) return relaxed;
        if (event.request.mode === "navigate") {
          return (await caches.match("./index.html")) || caches.match("./");
        }
        return Response.error();
      })
  );
});
