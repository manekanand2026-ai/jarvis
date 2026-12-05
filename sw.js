/* Jarvis service worker: app shell offline; pose model + MediaPipe cached after first use. */
const SHELL = "jarvis-shell-v11", RUNTIME = "jarvis-runtime-v1";
const FILES = ["./", "index.html", "app.js", "camera.js", "guide.js", "biomech.html", "biomech.js", "biomech-core.js", "manifest.json", "icons/icon-192.png", "icons/icon-512.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== RUNTIME).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.hostname === "script.google.com") return;
  if (u.origin === location.origin) {
    // network first for the app itself so updates arrive, cache fallback offline
    e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(SHELL).then(s => s.put(e.request, c)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  } else if (u.hostname === "cdn.jsdelivr.net" || u.hostname === "storage.googleapis.com") {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(RUNTIME).then(s => s.put(e.request, c)); } return r; })));
  }
});
