importScripts("https://www.gstatic.com/firebasejs/8.10.1/firebase-app.js");
importScripts("https://www.gstatic.com/firebasejs/8.10.1/firebase-messaging.js");

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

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

  const isAdminAudience = String(data.audience || "").toLowerCase() === "admin";
  const title = notif.title || data.title || (isAdminAudience ? "Bhavya Admin Alert" : "Bhavya Diagnostics");
  const rawBody = notif.body || data.body || (isAdminAudience ? "New activity in Admin Panel." : "You have a new health update.");
  const body = isAdminAudience
    ? (String(rawBody).trim() || "New activity in Admin Panel.")
    : (sanitizeNotificationBody(rawBody) || "You have a new health update.");
  const targetUrl = data.url || (isAdminAudience ? "/admin.html" : "/patient_dashboard/patient_dashboard.html");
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
