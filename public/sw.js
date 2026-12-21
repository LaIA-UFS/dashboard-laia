const version = "laia-public-1";
self.addEventListener("install", (e) =>
  e.waitUntil(
    (async () => {
      const cache = await caches.open(version);
      await cache.addAll(["/offline.html", "/laia-192.png"]);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("laia-public-") && key !== version)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (e) => {
  if (
    e.request.method === "GET" &&
    e.request.mode === "navigate" &&
    new URL(e.request.url).origin === self.location.origin
  )
    e.respondWith(fetch(e.request).catch(() => caches.match("/offline.html")));
});
self.addEventListener("push", (e) =>
  e.waitUntil(
    (async () => {
      const { path, id } = e.data.json();
      await self.registration.showNotification("LaIAMAP", {
        body: "Há uma atualização na sua conta.",
        icon: "/laia-192.png",
        tag: id,
        data: { path },
      });
      for (const c of await self.clients.matchAll({ type: "window" }))
        c.postMessage("refresh");
    })(),
  ),
);
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const path = e.notification.data.path;
  e.waitUntil(
    self.clients.openWindow(
      /^\/(tarefas|calendario)\?id=[a-f0-9-]{36}$/.test(path)
        || path === "/frequencia" || path === "/perfil?minhaFrequencia=1"
        ? path
        : "/notificacoes",
    ),
  );
});
