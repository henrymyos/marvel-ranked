// Opens the site without a connection. Network first for every file, so a deploy
// shows at once; the saved copy is used when the network fails or is slower than
// PATIENCE. Covers on other hosts are left to the browser's own cache.
const CACHE = "marvel-v1";
const PATIENCE = 3000; // ms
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

// Pages opened from the saved copy: their files come from it too, so an old page never runs new scripts.
const savedPages = new Set();

async function savedCopy(e) {
  const saved = await caches.match(e.request) ?? (e.request.mode === "navigate" ? await caches.match("/") : undefined);
  if (saved && e.request.mode === "navigate") savedPages.add(e.resultingClientId);
  return saved;
}

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;
  let answered = false;
  const live = fetch(request).then((res) => { answered = true; return res; });
  // Runs on after a saved copy was shown, so the next visit has the new files.
  e.waitUntil(live.then((res) => {
    if (!res.ok) return;
    const copy = res.clone();
    return caches.open(CACHE).then((c) => c.put(request, copy));
  }).catch(() => {}));
  // shortcut: times the wait for the first byte only; a download that stalls halfway still waits for the browser.
  const slow = new Promise((ok) => setTimeout(ok, savedPages.has(e.clientId) ? 0 : PATIENCE))
    .then(async () => (answered ? undefined : await savedCopy(e)) ?? live);
  e.respondWith(Promise.race([live, slow]).catch(async (err) => {
    const saved = await savedCopy(e);
    if (saved) return saved;
    throw err;
  }));
});
