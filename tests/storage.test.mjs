// app.js must still run when the browser blocks storage: every access to
// localStorage throws there, so it falls back to an in-memory store.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const shim = app.match(/const store = \(\(\) => \{[\s\S]*?\n\}\)\(\);\n/)[0];
const load = (ctx) => vm.runInContext(`${shim};globalThis.s = store;`, vm.createContext(ctx)) ?? ctx.s;

test("blocked storage falls back to memory", () => {
  const ctx = {};
  Object.defineProperty(ctx, "localStorage", { get() { throw new Error("SecurityError"); } });
  const s = load(ctx);
  assert.equal(s.getItem("k"), null);
  s.setItem("k", 5);
  assert.equal(s.getItem("k"), "5");
  s.removeItem("k");
  assert.equal(s.getItem("k"), null);
});

test("working storage is used as is", () => {
  const ls = { getItem: () => null };
  assert.equal(load({ localStorage: ls }), ls);
});
