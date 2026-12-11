/* SyncBeat offline shell.
   Cache-first for same-origin assets, network-first for navigations with a
   cached fallback, so the app opens with the network switched off. */
const CACHE = "syncbeat-shell-v3";
const CORE = ["./", "./manifest.webmanifest", "./icon.svg", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.all(CORE.map((url) => cache.add(url).catch(() => undefined)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // The library API and the sync socket always need the live server.
  if (url.pathname.startsWith("/api/") || url.pathname === "/ws") return;

  // Navigations: try the network, fall back to the cached shell.
  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          const cache = await caches.open(CACHE);
          cache.put(request, response.clone());
          cache.put("./", response.clone());
          return response;
        } catch {
          const cache = await caches.open(CACHE);
          return (await cache.match(request)) || (await cache.match("./")) || Response.error();
        }
      })(),
    );
    return;
  }

  // Everything else: cache first, then network, and store what we fetched.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(request);
      if (hit) return hit;
      try {
        const response = await fetch(request);
        if (response.ok) cache.put(request, response.clone());
        return response;
      } catch {
        return hit || Response.error();
      }
    })(),
  );
});
