// A tab left open on an older copy of the board must never save over newer
// edits from another tab, and every save reports whether it stuck.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const src = app.match(/const boardSnapshot[\s\S]*?\nfunction persist[\s\S]*?\n}\n/)[0];

function boot(storeInit = {}, { memory = false } = {}) {
  const m = new Map(Object.entries(storeInit));
  const store = {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
    ...(memory ? { memory: true } : {}),
  };
  const handlers = {};
  const on = (type, fn) => ((handlers[type] ??= []).push(fn));
  const ctx = vm.createContext({
    store,
    disk: store,
    USER_KEY: "marvelRankedUser",
    EDITS_KEY: "marvelRankedEdits.v2:henry",
    GUESS_KEY: "marvelRankedGuesses.v2:henry",
    reloads: 0,
    statuses: [],
    location: { reload() { ctx.reloads++; } },
    addEventListener: on,
    document: { hidden: false, addEventListener: on },
    navigator: {},
    saveStatus: (s) => ctx.statuses.push(s),
  });
  vm.runInContext(`${src};globalThis.persist = persist;`, ctx);
  const fire = (type) => (handlers[type] ?? []).forEach((fn) => fn({}));
  return { ctx, m, fire };
}

test("this tab's own saves never make it reload", () => {
  const { ctx, fire } = boot({ marvelRankedUser: "Henry" });
  ctx.persist(["marvelRankedEdits.v2:henry", '{"movies":[]}']);
  ctx.persist(["marvelRankedGuesses.v2:henry", "{}"]);
  ["storage", "pageshow", "visibilitychange"].forEach(fire);
  assert.equal(ctx.reloads, 0);
  assert.deepEqual([...ctx.statuses], ["saved", "saved"]);
});

test("a save from another tab reloads this one before it can overwrite", () => {
  for (const event of ["storage", "pageshow", "visibilitychange"]) {
    const { ctx, m, fire } = boot({ marvelRankedUser: "Henry", "marvelRankedEdits.v2:henry": "old" });
    m.set("marvelRankedEdits.v2:henry", "newer, from another tab");
    fire(event);
    assert.equal(ctx.reloads, 1, event);
  }
});

test("signing in or out in another tab reloads; another name's board does not", () => {
  const a = boot({ marvelRankedUser: "Henry" });
  a.m.set("marvelRankedEdits.v2:james", "his board");
  a.fire("storage");
  assert.equal(a.ctx.reloads, 0);
  a.m.delete("marvelRankedUser");
  a.fire("storage");
  assert.equal(a.ctx.reloads, 1);
});

test("a refused write says so instead of throwing", () => {
  const { ctx } = boot();
  ctx.store.setItem = () => { throw new Error("QuotaExceededError"); };
  assert.doesNotThrow(() => ctx.persist(["marvelRankedEdits.v2:henry", "x"]));
  assert.deepEqual([...ctx.statuses], ["failed"]);
});

test("memory-only storage reports blocked, not saved", () => {
  const { ctx } = boot({}, { memory: true });
  ctx.persist(["marvelRankedEdits.v2:henry", "x"]);
  assert.deepEqual([...ctx.statuses], ["blocked"]);
});

test("a save whose second write fails says failed, not Saved", () => {
  const { ctx, m } = boot();
  const set = ctx.store.setItem;
  ctx.store.setItem = (k, v) => {
    if (k === "marvelRankedGuesses.v2:henry") throw new Error("QuotaExceededError");
    set(k, v);
  };
  ctx.persist(["marvelRankedEdits.v2:henry", "board"], ["marvelRankedGuesses.v2:henry", "big"]);
  assert.deepEqual([...ctx.statuses], ["failed"]);
  // the write that did stick is this tab's own, so it must not trigger a reload
  ctx.store.setItem = set;
  ctx.persist(["marvelRankedGuesses.v2:henry", "{}"]);
  assert.equal(ctx.reloads, 0);
  assert.equal(m.get("marvelRankedEdits.v2:henry"), "board");
});

test("a save racing another tab's unhandled write reloads instead of overwriting", () => {
  const { ctx, m } = boot({ marvelRankedUser: "Henry", "marvelRankedEdits.v2:henry": "old" });
  m.set("marvelRankedEdits.v2:henry", "newer, from another tab"); // its storage event hasn't run yet
  ctx.persist(["marvelRankedGuesses.v2:henry", "{}"]);
  assert.equal(ctx.reloads, 1);
  assert.equal(m.get("marvelRankedEdits.v2:henry"), "newer, from another tab");
  assert.equal(m.has("marvelRankedGuesses.v2:henry"), false);
});
