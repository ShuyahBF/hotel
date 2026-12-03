// Service worker du site (lot 9, mode hors connexion) : garde la coquille du site (page d'accueil + fichiers /assets)
// pour que l'application s'ouvre sans Internet. Les appels /api et /uploads ne passent JAMAIS par ce cache.
const VERSION = "hotel-coquille-v1";

// Installation : prise de contrôle immédiate
self.addEventListener("install", () => self.skipWaiting());

// Activation : suppression des anciens caches
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((cles) => Promise.all(cles.filter((c) => c !== VERSION).map((c) => caches.delete(c)))).then(() => self.clients.claim()));
});

// Réponses : /assets en « cache d'abord » (noms uniques à chaque compilation), navigation en « réseau d'abord, cache en secours »
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/uploads/")) return;

  if (url.pathname.startsWith("/assets/")) {
    e.respondWith(caches.open(VERSION).then(async (cache) => {
      const trouve = await cache.match(req);
      if (trouve) return trouve;
      const rep = await fetch(req);
      if (rep.ok) cache.put(req, rep.clone());
      return rep;
    }));
    return;
  }

  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((rep) => {
      if (rep.ok) caches.open(VERSION).then((c) => c.put("/index.html", rep.clone()));
      return rep;
    }).catch(() => caches.open(VERSION).then((c) => c.match("/index.html")).then((r) => r || Response.error())));
  }
});
