// fintrace service worker: lets the installed app open offline so Quick Record can queue entries, and shows reminder pushes.
// Hashed build assets are cached on first use; the Overview and Record pages are cached each time
// they load online and served from the cache only when the network fails.
const STATIC = "fintrace-static-v2";
const PAGES = "fintrace-pages-v2";
const OFFLINE_PAGES = ["/", "/record"];

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== STATIC && k !== PAGES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            // Clone before returning: once the page reads the body, it can't be copied.
            if (res.ok) {
              const copy = res.clone();
              event.waitUntil(caches.open(STATIC).then((c) => c.put(request, copy)));
            }
            return res;
          }),
      ),
    );
    return;
  }

  if (request.mode === "navigate" && OFFLINE_PAGES.includes(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          // Signed out: drop the private pages this device kept.
          if (res.redirected && new URL(res.url).pathname === "/login") event.waitUntil(caches.delete(PAGES));
          else if (res.ok) {
            const copy = res.clone();
            event.waitUntil(caches.open(PAGES).then((c) => c.put(url.pathname, copy)));
          }
          return res;
        })
        .catch(async () => (await caches.match(url.pathname)) || (await caches.match("/")) || (await caches.match("/record")) || Response.error()),
    );
  }
});

// Reminder pushes from /api/reminders: { title, body, url }. A tap opens (or focuses) that page.
self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(
    self.registration.showNotification(data.title || "fintrace", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: "fintrace-reminder",
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((all) => {
      const open = all.find((c) => c.url.startsWith(self.location.origin));
      return open ? open.navigate(url).then((c) => (c || open).focus()) : self.clients.openWindow(url);
    }),
  );
});
