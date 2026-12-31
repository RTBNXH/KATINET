/* KATINET service worker (Ivan 2026-12-30: pin to home screen like an app).
   Network-first for the shell so updates/wallet code are never served stale;
   cache is only an offline fallback. Cross-origin gateway traffic and all
   non-GET requests pass straight through — never cached, never intercepted. */
const CACHE = "katinet-pwa-v1";
const SHELL = ["./", "./index.html", "./manifest.webmanifest",
  "./icons/kati.svg", "./icons/kati-maskable.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // gateways: untouched
  if (req.mode === "navigate" || url.pathname.endsWith("/index.html") || url.pathname.endsWith("/")) {
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put("./index.html", copy));
      return res;
    }).catch(() => caches.match("./index.html")));
    return;
  }
  e.respondWith(fetch(req).then((res) => {
    if (res.ok && /\.(svg|png|webmanifest)$/.test(url.pathname)) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  }).catch(() => caches.match(req)));
});
