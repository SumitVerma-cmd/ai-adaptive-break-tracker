// BlinkFlow service worker: only used to show notifications (with action buttons)
// and to route notification clicks back to the open app. No caching, no network use.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const action = event.action || "open";
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const c of all) {
        c.postMessage({ type: "bf-notification-action", action, tag: event.notification.tag });
      }
      if (all.length > 0) {
        try {
          await all[0].focus();
        } catch (e) {
          /* focus can be refused by the browser */
        }
      } else {
        await self.clients.openWindow("/");
      }
    })()
  );
});
