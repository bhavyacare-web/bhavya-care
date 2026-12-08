importScripts("https://www.gstatic.com/firebasejs/8.10.1/firebase-app.js");
importScripts("https://www.gstatic.com/firebasejs/8.10.1/firebase-messaging.js");

// Har bade update par sirf yeh version number badha dein
const CACHE_NAME = "bhavya-pwa-v20261208-1";

const CORE_ASSETS = [
  "/",
  "/index.html",
  "/manifest.json",
  "/app.js",
  "/bhavya-utils.js",
  "/custom-alert.js",
  "/booking/booking.html",
  "/booking/booking.js",
  "/vip/vip_member.html",
  "/vip/vip_member.js",
  "/patient_dashboard/patient_dashboard.html",
  "/patient_dashboard/patient_dashboard.js",
  "/retest/retest.html",
  "/retest/retest.js",
  "/admin.html",
  "/admin.js",
  "/prescription.html",
  "/contact.html",
  "/withdraw.html",
  "/about.html",
  "/terms.html",
  "/privacy.html",
  "/refund.html",
  "/image/BHAVYA%20DIAGNOSTICS%20LOGO.jpg",
  "/image/logo.jpeg"
];

// 1. INSTALL: Safe pre-cache (1 missing file se install fail nahi hoga)
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        CORE_ASSETS.map((url) =>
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

// 2. ACTIVATE: Saare purane caches delete karein aur turant control lein
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (key !== CACHE_NAME) return caches.delete(key);
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

// 3. FETCH: Network-First for HTML/JS/CSS (always fresh), Stale-While-Revalidate for images
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // External APIs (Firebase, Google Sheets/Apps Script, CDNs) ko cache na karein
  if (url.origin !== self.location.origin) return;

  const isImage =
    req.destination === "image" ||
    /\.(png|jpe?g|webp|svg|gif|ico)$/i.test(url.pathname);

  if (isImage) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req, { ignoreSearch: true }).then((cachedRes) => {
          const networkFetch = fetch(req)
            .then((netRes) => {
              if (netRes && netRes.ok) cache.put(req, netRes.clone());
              return netRes;
            })
            .catch(() => cachedRes);
          return cachedRes || networkFetch;
        })
      )
    );
    return;
  }

  // HTML, JS, CSS, JSON -> Network-First (naye updates turant dikhenge)
  event.respondWith(
    fetch(req, { cache: "no-cache" })
      .then((netRes) => {
        if (netRes && netRes.ok) {
          const resClone = netRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, resClone));
        }
        return netRes;
      })
      .catch(() =>
        caches
          .match(req, { ignoreSearch: true })
          .then((cached) => cached || caches.match("/index.html"))
      )
  );
});

// =======================================================
// FIREBASE CLOUD MESSAGING (BACKGROUND PUSH NOTIFICATIONS)
// =======================================================
firebase.initializeApp({
  apiKey: "AIzaSyC2nYH22wkYDhh-BWfHvkT-bQvdKLCxask",
  authDomain: "bhavya-care.firebaseapp.com",
  projectId: "bhavya-care",
  storageBucket: "bhavya-care.firebasestorage.app",
  messagingSenderId: "979254809111",
  appId: "1:979254809111:web:0181e0c97277a5d0d9c252",
  measurementId: "G-G82G4VWGGT"
});

const messaging = firebase.messaging();

// Strip generic role labels like "by Super Admin" or "by Admin" from push text
function sanitizeNotificationBody(rawText) {
  return String(rawText || "")
    .replace(/\s+by\s+(super\s*admin|admin|booking\s*admin|administrator|staff)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

messaging.onBackgroundMessage((payload) => {
  const notif = payload.notification || {};
  const data = payload.data || {};

  const title = notif.title || data.title || "Bhavya Diagnostics";
  const rawBody = notif.body || data.body || "You have a new health update.";
  const body = sanitizeNotificationBody(rawBody) || "You have a new health update.";
  const targetUrl = data.url || "/patient_dashboard/patient_dashboard.html";
  const imageUrl = notif.image || data.image || data.image_url || "";
  const notifTag = data.tag || data.type || ("bhavya-" + Date.now());

  const options = {
    body: body,
    icon: "/image/BHAVYA%20DIAGNOSTICS%20LOGO.jpg",
    badge: "/image/badge-icon.png",
    vibrate: [200, 100, 200],
    tag: notifTag,
    renotify: true,
    data: {
      url: targetUrl,
      image: imageUrl
    }
  };

  // Big Picture Banner Image (Admin Offers / Health Camp Posters)
  if (imageUrl && String(imageUrl).startsWith("http")) {
    options.image = imageUrl;
  }

  return self.registration.showNotification(title, options);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || "/patient_dashboard/patient_dashboard.html";

  let fullTargetUrl = rawUrl;
  try {
    fullTargetUrl = new URL(rawUrl, self.location.origin).href;
  } catch (e) {
    fullTargetUrl = self.location.origin + "/patient_dashboard/patient_dashboard.html";
  }

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          return client.focus().then(() => {
            if ("navigate" in client) {
              return client.navigate(fullTargetUrl).catch(() => {});
            }
          });
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(fullTargetUrl);
      }
    })
  );
});
