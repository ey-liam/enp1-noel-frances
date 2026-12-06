const CACHE_NAME = "noel-enp1-v36";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css?v=36",
  "./js/main.js?v=36",
  "./js/timestretch-worklet.js?v=36",
  "./js/engine.js?v=36",
  "./js/midi-guide.js?v=36",
  "./js/midi-visualizer.js?v=36",
  "./js/dj.js?v=36",
  "./js/lyrics.js?v=36",
  "./js/program-view.js?v=36",
  "./js/snow.js?v=36",
  "./js/ui-practice.js?v=36",
  "./js/ui-live.js?v=36",
  "./js/ui-songbook.js?v=36",
  "./js/ui-fullscreen.js?v=36",
  "./js/ui-vote.js?v=36",
  "./manifest.webmanifest",
  "./data/catalog.json?v=36",
  "./data/phonetics.json?v=36",
  "./data/translations.json?v=36",
  "./assets/icons/apple-touch-icon.png?v=36",
  "./assets/icons/icon-192.png?v=36",
  "./assets/icons/icon-512.png?v=36",
  "./assets/icons/favicon.png?v=36",
  "./assets/icons/qr-cancionero.svg?v=36",
  "./assets/icons/qr-cancionero.png?v=36",
  "./assets/fonts/fraunces-latin-ext-1.woff2",
  "./assets/fonts/fraunces-latin-2.woff2",
  "./assets/fonts/jakarta-latin-ext-1.woff2",
  "./assets/fonts/jakarta-latin-2.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        APP_SHELL.map((u) => cache.add(new Request(u, { cache: "reload" })))
      );
      try {
        const resp = await fetch("./data/catalog.json?v=36", { cache: "reload" });
        if (resp.ok) {
          const cat = await resp.json();
          const dataUrls = [];
          const seen = new Set();
          for (const t of [...(cat.tracks || []), ...(cat.interludes || [])]) {
            if (t.lrc) {
              const u = `./${t.lrc}?v=36`;
              if (!seen.has(u)) {
                seen.add(u);
                dataUrls.push(u);
              }
            }
            if (t.midi && t.midi.src && !t.midi.maintenance) {
              const mu = `./${t.midi.src}?v=36`;
              if (!seen.has(mu)) {
                seen.add(mu);
                dataUrls.push(mu);
              }
            }
          }
          for (let i = 0; i < dataUrls.length; i += 10) {
            const batch = dataUrls.slice(i, i + 10);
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

  // Cache-first for lightweight covers, app icons and fonts
  if (
    url.pathname.includes("/assets/covers/") ||
    url.pathname.includes("/assets/icons/") ||
    url.pathname.includes("/assets/fonts/")
  ) {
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
