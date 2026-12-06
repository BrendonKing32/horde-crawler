// Service worker for offline play. Generated into dist/sw.js at build time by build/pwa.ts, which fills in
// the cache version and the list of build files below. Plain JS on purpose: it runs in the worker, not the page.
const VERSION = "__VERSION__";
const CACHE = `hc-${VERSION}`;
const PRECACHE = __PRECACHE__;

self.addEventListener("install", (event) => {
  // Cache the whole build before this worker can take over. A failed download leaves the old one in charge.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
  // No skipWaiting here: the page asks for it (between runs) when the player accepts the update.
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith("hc-") && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "skipWaiting") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    // Page loads go to the network first, so a fixed deploy always reaches players who are online;
    // the cached page is only the offline fallback.
    event.respondWith(fetch(req).catch(async () => (await caches.match("./", { ignoreSearch: true, ignoreVary: true })) ?? Response.error()));
    return;
  }
  // Build files are content-hashed, so a cached copy is always the right one. ignoreVary: module scripts are
  // requested with an Origin header and hosts answer "Vary: Origin", which would otherwise miss every time.
  event.respondWith(caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit ?? fetch(req)));
});
