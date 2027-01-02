// Browser Back changes the tab, so it must take the open popup with it: a head-to-head
// Apply or an expected-rating pick would otherwise act on a tab that is no longer showing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const fn = (name) => app.match(new RegExp(`\nfunction ${name}\\([\\s\\S]*?\n}\n`))[0];

for (const [browser, CloseWatcher] of [["Safari", undefined], ["Chrome", class { destroy() { this.gone = true; } }]]) {
  test(`going to another tab closes the popup once (${browser})`, () => {
    const window = new EventTarget();
    const ctx = vm.createContext({ window, CloseWatcher, document: { querySelectorAll: () => [] } });
    vm.runInContext(fn("onBackPress"), ctx);
    let closed = 0;
    const watcher = ctx.onBackPress(() => { closed++; watcher.destroy(); });
    window.dispatchEvent(new Event("hashchange"));
    window.dispatchEvent(new Event("hashchange"));
    assert.equal(closed, 1);
  });
}

test("what is behind a popup is out of reach until it closes, also with two open", () => {
  const page = {}, below = {}, card = {}, open = [page, below];
  const ctx = vm.createContext({ window: new EventTarget(), CloseWatcher: undefined, document: { querySelectorAll: () => open } });
  vm.runInContext(fn("onBackPress"), ctx);
  const first = ctx.onBackPress(() => {}, below);
  assert.deepEqual([page.inert, below.inert], [true, undefined]);
  open.push(card);
  const second = ctx.onBackPress(() => {}, card);
  assert.deepEqual([page.inert, below.inert, card.inert], [true, true, undefined]);
  second.destroy();
  assert.deepEqual([page.inert, below.inert], [true, false]);
  first.destroy();
  assert.equal(page.inert, false);
});

test("changing the tab closes the expected-rating picker", () => {
  const calls = [];
  const ctx = vm.createContext({
    document: { querySelectorAll: () => [] },
    closeGuessPop: () => calls.push("close"),
    currentView: "rankings",
    views: { phases: () => calls.push("phases") },
  });
  vm.runInContext(fn("showView"), ctx);
  ctx.showView("phases");
  assert.deepEqual(calls, ["close", "phases"]);
});
