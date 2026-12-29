self.addEventListener("push", (event) => {
  const payload = event.data?.json() || {};
  const { title, body, tag } = payload.data || payload;
  event.waitUntil(
    self.registration.showNotification(title || "LIFE OS", { body, tag }),
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.openWindow("/"));
});
