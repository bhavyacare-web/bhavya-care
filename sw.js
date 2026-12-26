const CACHE_NAME = "bhavya-diagnostics-v24";

const PRECACHE_ASSETS = [
  "/",
  "/index.html",
  "/manifest.json",
  "/app.js",
  "/bhavya-utils.js",
  "/custom-alert.js",
  "/booking/booking.html",
  "/vip/vip_member.html",
  "/patient_dashboard/patient_dashboard.html",
  "/image/logo.jpeg",
  "/image/BHAVYA%20DIAGNOSTICS%20LOGO.jpg"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        PRECACHE_ASSETS.map((url) =>
          fetch(url, { cache: "no-store" })
            .then((res) => {
              if (res && res.ok) return cache.put(url, res);
            })
            .catch(() => {})
        )
      )
    )
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never cache the service workers themselves
  if (url.pathname.endsWith("/sw.js") || url.pathname.endsWith("/firebase-messaging-sw.js")) {
    return;
  }

  const isImage =
    req.destination === "image" ||
    /\.(png|jpe?g|webp|svg|gif|ico)$/i.test(url.pathname);

  if (isImage) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req, { ignoreSearch: true }).then((cachedRes) => {
          const networkFetch = fetch(req)
            .then((networkRes) => {
              if (networkRes && networkRes.status === 200 && networkRes.type === "basic") {
                cache.put(req, networkRes.clone()).catch(() => {});
              }
              return networkRes;
            })
            .catch(() => cachedRes);
          return cachedRes || networkFetch;
        })
      )
    );
    return;
  }

  // HTML, JS, CSS -> Network-First with HTTP cache bypass (always serves latest updates)
  event.respondWith(
    fetch(req, { cache: "no-cache" })
      .then((networkRes) => {
        if (networkRes && networkRes.status === 200 && networkRes.type === "basic") {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return networkRes;
      })
      .catch(() =>
        caches
          .match(req, { ignoreSearch: true })
          .then((cached) => cached || caches.match("/index.html"))
      )
  );
});
