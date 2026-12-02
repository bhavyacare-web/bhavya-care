importScripts("https://www.gstatic.com/firebasejs/8.10.1/firebase-app.js");
importScripts("https://www.gstatic.com/firebasejs/8.10.1/firebase-messaging.js");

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

messaging.onBackgroundMessage((payload) => {
  const notif = payload.notification || {};
  const data = payload.data || {};
  const title = notif.title || data.title || "Bhavya Diagnostics";
  const body = notif.body || data.body || "You have a new health update.";
  const targetUrl = data.url || "/patient_dashboard/patient_dashboard.html";

  self.registration.showNotification(title, {
    body: body,
    icon: "/image/BHAVYA%20DIAGNOSTICS%20LOGO.jpg",
    badge: "/image/BHAVYA%20DIAGNOSTICS%20LOGO.jpg",
    vibrate: [200, 100, 200],
    data: { url: targetUrl }
  });
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/patient_dashboard/patient_dashboard.html";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(targetUrl);
    })
  );
});
