// cleanGuesses guards the guesses that come back from the sheet web app:
// title guesses render as HTML, so anything but the site's own shapes drops.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const src = app.match(/const okRating[\s\S]*?\nfunction cleanGuesses[\s\S]*?\n}\n/)[0];
const ctx = vm.createContext({});
vm.runInContext(`const LEGACY_STORE = "__legacy";\n${src};globalThis.f = cleanGuesses;`, ctx);
const clean = (x) => JSON.parse(JSON.stringify(ctx.f(x)));

test("keeps the shapes the site writes", () => {
  const g = { "Blade": 7, "X": 0, __heroes: ["thor", "hulk"], __legacy: { "Daredevil Season 1": 9, "Loki": null } };
  assert.deepEqual(clean(g), g);
});

test("drops markup, strings, floats and out-of-range ratings", () => {
  assert.deepEqual(clean({
    a: "<img src=x onerror=alert(1)>", b: "7", c: 7.5, d: 11, e: -1, f: { x: 1 },
    __heroes: ["ok", { evil: 1 }, 3], __legacy: { s: "<b>", t: 4, u: 12 },
  }), { __heroes: ["ok"], __legacy: { t: 4 } });
});

test("non-objects give an empty store", () => {
  for (const x of [null, undefined, "x", 5, [1, 2]]) assert.deepEqual(clean(x), {});
});
