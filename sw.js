const CACHE_NAME = "noel-enp1-v12";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css?v=12",
  "./js/main.js?v=12",
  "./js/timestretch-worklet.js?v=12",
  "./js/engine.js",
  "./js/dj.js",
  "./js/lyrics.js",
  "./js/snow.js",
  "./js/ui-practice.js",
  "./js/ui-live.js",
  "./js/ui-songbook.js",
  "./js/ui-fullscreen.js",
  "./js/ui-vote.js",
  "./manifest.webmanifest",
  "./data/catalog.json",
  "./data/phonetics.json",
  "./assets/icons/apple-touch-icon.png?v=5",
  "./assets/icons/icon-192.png?v=5",
  "./assets/icons/icon-512.png?v=5",
  "./assets/icons/favicon.png?v=5",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        APP_SHELL.map((u) => cache.add(new Request(u, { cache: "reload" })))
      );
      try {
        const resp = await fetch("./data/catalog.json", { cache: "reload" });
        if (resp.ok) {
          const cat = await resp.json();
          const extras = new Set();
          for (const t of [...(cat.tracks || []), ...(cat.interludes || [])]) {
            if (t.cover) extras.add(`./${t.cover}`);
            if (t.lrc) extras.add(`./${t.lrc}`);
          }
          await Promise.allSettled(
            Array.from(extras).map((u) => cache.add(new Request(u, { cache: "reload" })))
          );
        }
      } catch {}
    })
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

  // Audio streams and local disk audio bypass CacheStorage
  if (url.pathname.includes("/assets/audio/") || url.pathname.startsWith("/local-audio/")) {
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
