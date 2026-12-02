const CACHE_NAME = "noel-enp1-v14";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css?v=14",
  "./js/main.js?v=14",
  "./js/timestretch-worklet.js?v=14",
  "./js/engine.js?v=14",
  "./js/dj.js?v=14",
  "./js/lyrics.js?v=14",
  "./js/program-view.js?v=14",
  "./js/snow.js?v=14",
  "./js/ui-practice.js?v=14",
  "./js/ui-live.js?v=14",
  "./js/ui-songbook.js?v=14",
  "./js/ui-fullscreen.js?v=14",
  "./js/ui-vote.js?v=14",
  "./manifest.webmanifest",
  "./data/catalog.json?v=14",
  "./data/phonetics.json?v=14",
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
        const resp = await fetch("./data/catalog.json?v=14", { cache: "reload" });
        if (resp.ok) {
          const cat = await resp.json();
          const lrcUrls = [];
          const seen = new Set();
          for (const t of [...(cat.tracks || []), ...(cat.interludes || [])]) {
            if (t.lrc) {
              const u = `./${t.lrc}?v=14`;
              if (!seen.has(u)) {
                seen.add(u);
                lrcUrls.push(u);
              }
            }
          }
          for (let i = 0; i < lrcUrls.length; i += 10) {
            const batch = lrcUrls.slice(i, i + 10);
            await Promise.allSettled(
              batch.map((u) => cache.add(new Request(u, { cache: "reload" })))
            );
          }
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
