// Opens the site without a connection. Network first for every file, so a deploy
// shows at once; the saved copy is used only when the network fails. Covers on
// other hosts are left to the browser's own cache.
const CACHE = "marvel-v1";
// Everything index.html needs (tests/offline.test.mjs keeps this list complete), so one visit is enough.
const SHELL = ["/", "styles.css", "fonts/oswald-latin.woff2", "manifest.json",
  "data.js", "releases.js", "imdb.js", "rt.js", "covers.js", "characters.js", "app.js"];

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;
  e.respondWith(fetch(request).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(request, copy)));
    }
    return res;
  }).catch(async (err) => {
    const saved = await caches.match(request) ?? (request.mode === "navigate" ? await caches.match("/") : undefined);
    if (saved) return saved;
    throw err;
  }));
});
