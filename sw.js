const CACHE_NAME = "noel-enp1-v28";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css?v=28",
  "./js/main.js?v=28",
  "./js/timestretch-worklet.js?v=28",
  "./js/engine.js?v=28",
  "./js/midi-guide.js?v=28",
  "./js/midi-visualizer.js?v=28",
  "./js/dj.js?v=28",
  "./js/lyrics.js?v=28",
  "./js/program-view.js?v=28",
  "./js/snow.js?v=28",
  "./js/ui-practice.js?v=28",
  "./js/ui-live.js?v=28",
  "./js/ui-songbook.js?v=28",
  "./js/ui-fullscreen.js?v=28",
  "./js/ui-vote.js?v=28",
  "./manifest.webmanifest",
  "./data/catalog.json?v=28",
  "./data/phonetics.json?v=28",
  "./assets/icons/apple-touch-icon.png?v=28",
  "./assets/icons/icon-192.png?v=28",
  "./assets/icons/icon-512.png?v=28",
  "./assets/icons/favicon.png?v=28",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.allSettled(
        APP_SHELL.map((u) => cache.add(new Request(u, { cache: "reload" })))
      );
      try {
        const resp = await fetch("./data/catalog.json?v=28", { cache: "reload" });
        if (resp.ok) {
          const cat = await resp.json();
          const dataUrls = [];
          const seen = new Set();
          for (const t of [...(cat.tracks || []), ...(cat.interludes || [])]) {
            if (t.lrc) {
              const u = `./${t.lrc}?v=28`;
              if (!seen.has(u)) {
                seen.add(u);
                dataUrls.push(u);
              }
            }
            if (t.midi && t.midi.src && !t.midi.maintenance) {
              const mu = `./${t.midi.src}?v=28`;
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
