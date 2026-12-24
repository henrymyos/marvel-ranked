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
    const ctx = vm.createContext({ window, CloseWatcher });
    vm.runInContext(fn("onBackPress"), ctx);
    let closed = 0;
    const watcher = ctx.onBackPress(() => { closed++; watcher.destroy(); });
    window.dispatchEvent(new Event("hashchange"));
    window.dispatchEvent(new Event("hashchange"));
    assert.equal(closed, 1);
  });
}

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
