// The offline copy is only complete if sw.js saves every file index.html loads.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const shell = new Function(`${read("sw.js").match(/const SHELL = \[[^\]]*\];/)[0]} return SHELL;`)();

test("every file index.html loads is saved for offline use, and exists", () => {
  const html = read("index.html").replace(/<!--[\s\S]*?-->/g, "");
  const used = [...html.matchAll(/<script src="([^"]+)"/g), ...html.matchAll(/<link rel="(?:stylesheet|preload|manifest)" href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(used.length >= 10);
  assert.deepEqual(used.filter((f) => !shell.includes(f)), []);
  // addAll fails as a whole on one missing file, which would switch offline use off.
  assert.deepEqual(shell.filter((f) => f !== "/" && !existsSync(new URL(`../${f}`, import.meta.url))), []);
});

// Runs sw.js with a fake network and cache; `fire` sends one request and returns what the page gets.
function worker(fetch, saved) {
  const on = {}, timers = [];
  const cache = { put: async (r, res) => { saved[r.url] = res.body; } };
  const caches = { open: async () => cache, match: async (r) => { const body = saved[r.url ?? new URL(r, "https://x.test").href]; return body && { body }; } };
  new Function("self", "location", "caches", "fetch", "setTimeout", read("sw.js"))(
    { addEventListener: (type, fn) => { on[type] = fn; } }, { origin: "https://x.test" }, caches, fetch, (fn, ms) => { timers.push(ms); if (ms <= 5000) setImmediate(fn); });
  const fire = (path, extra = {}) => {
    const { mode = "no-cors", ...ids } = extra, kept = [];
    let answer;
    on.fetch({ request: { method: "GET", url: `https://x.test${path}`, mode }, ...ids, waitUntil: (p) => kept.push(p), respondWith: (p) => { answer = p; } });
    return { answer, kept: () => Promise.all(kept) };
  };
  return { fire, timers };
}
const reply = (body) => ({ ok: true, body, clone: () => ({ body }) });
const hangs = Symbol("still waiting");
const orHang = (p) => Promise.race([p, new Promise((ok) => setTimeout(ok, 100, hangs))]);

test("a network that never answers opens the saved copy, and a late answer is saved for next time", async () => {
  const saved = { "https://x.test/": "old page", "https://x.test/app.js": "old app" };
  const late = [];
  const { fire, timers } = worker(() => new Promise((ok) => late.push(ok)), saved);
  const page = fire("/", { mode: "navigate", resultingClientId: "p1" });
  assert.equal((await orHang(page.answer)).body, "old page");
  assert.ok(timers[0] >= 1000);
  // Its files don't wait a second time.
  const app = fire("/app.js", { clientId: "p1" });
  assert.equal((await orHang(app.answer)).body, "old app");
  assert.equal(timers[1], 0);
  late[1](reply("new app"));
  await app.kept();
  assert.equal(saved["https://x.test/app.js"], "new app");
  // Nothing saved: keep waiting for the network.
  const art = fire("/art/x.webp", { clientId: "p1" });
  assert.equal(await orHang(art.answer), hangs);
  late[2](reply("art"));
  assert.equal((await art.answer).body, "art");
});

test("a network that answers wins over the saved copy; one that fails uses it", async () => {
  const saved = { "https://x.test/": "old page" };
  const online = worker(async () => reply("new page"), saved);
  const page = online.fire("/", { mode: "navigate", resultingClientId: "p1" });
  assert.equal((await page.answer).body, "new page");
  await page.kept();
  // Once the wait is over, this fresh page's files still go to the network first.
  await new Promise((ok) => setTimeout(ok, 20));
  online.fire("/app.js", { clientId: "p1" });
  assert.equal(online.timers[1], online.timers[0]);
  const { fire } = worker(async () => { throw new TypeError("offline"); }, saved);
  assert.equal((await fire("/?a=1", { mode: "navigate", resultingClientId: "p2" }).answer).body, "new page");
  await assert.rejects(fire("/art/x.webp", { clientId: "p2" }).answer, /offline/);
});
