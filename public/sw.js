// Service worker: keeps a copy of the game on the device so it still loads with no internet
// (handy for pass-and-play on a tablet). Only used in the published build, over https.
//
// Strategy: answer from the saved copy right away when there is one, and refresh that copy
// from the network in the background. So an update shows up on the NEXT launch.
// Bump CACHE when you want every device to drop its old copy completely.

const CACHE = "aha-v1";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const saved = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
      const fresh = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => saved);
      if (saved) {
        event.waitUntil(fresh);
        return saved;
      }
      return fresh;
    }),
  );
});
