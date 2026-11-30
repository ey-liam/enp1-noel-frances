const CACHE_NAME = "noel-enp1-v3";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.webmanifest",
  "./data/catalog.json",
  "./data/phonetics.json",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/favicon.png",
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
      Promise.allSettled(APP_SHELL.map((u) => cache.add(u)))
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

  // Network-first with fast cache fallback for JSON and LRC lyrics
  if (url.pathname.endsWith(".json") || url.pathname.endsWith(".lrc")) {
    event.respondWith(
      fetch(event.request)
        .then((resp) => {
          if (resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return resp;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // Cache-first with on-demand save for app shell, covers, and M4A audio stems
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
});
