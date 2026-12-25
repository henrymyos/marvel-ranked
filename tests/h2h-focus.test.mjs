// h2hKeptFocus decides where focus lands after the head-to-head popup redraws:
// the arrow keys pick from anywhere, so Apply/Cancel/skip must not lose focus to a pick.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const src = app.match(/const H2H_KEEP_FOCUS[\s\S]*?\nfunction h2hKeptFocus[\s\S]*?\n}\n/)[0];
const ctx = vm.createContext({});
vm.runInContext(`${src};globalThis.f = h2hKeptFocus;`, ctx);

const el = (sel) => ({ matches: (s) => s === sel });
const modalWith = (...kids) => ({ contains: (x) => kids.includes(x) });

test("keeps focus on Apply, Cancel, skip and undo", () => {
  for (const sel of ["[data-apply]", "[data-cancel]", ".h2hskip", ".h2hback"]) {
    const btn = el(sel);
    assert.equal(ctx.f(btn, modalWith(btn)), sel);
  }
});

test("a pick, the page behind, or nothing falls back to the first pick", () => {
  const pick = el(".h2hpick"), opener = el("[data-apply]");
  assert.equal(ctx.f(pick, modalWith(pick)), undefined);
  assert.equal(ctx.f(opener, modalWith()), undefined); // outside the popup
  assert.equal(ctx.f(null, modalWith()), undefined);
});
