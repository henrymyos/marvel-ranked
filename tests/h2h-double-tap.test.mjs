// Head-to-head: the next matchup is drawn where the last one was tapped.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");

test("a double tap, a held arrow or a held Enter answers one matchup", () => {
  let now = 0;
  let onKey, back, disarmed = false;
  const clicks = {};
  const el = (sel) => ({ addEventListener: (_, f) => { clicks[sel] = f; }, focus: () => {} });
  const modal = { innerHTML: "", querySelector: el, querySelectorAll: () => [], contains: () => false, remove: () => { modal.gone = true; } };
  const ctx = vm.createContext({
    performance: { now: () => now },
    asDialog: () => {},
    onBackPress: (close) => { back = close; return { destroy: () => { disarmed = true; } }; },
    document: {
      activeElement: null,
      body: { appendChild: () => {} },
      createElement: () => modal,
      addEventListener: (_, f) => { onKey = f; },
      removeEventListener: () => {},
    },
  });
  vm.runInContext(app.slice(app.indexOf("const H2H_SEED_SPREAD"), app.indexOf("// A group legend")), ctx);
  const keys = ["a", "b", "c", "d", "e"];
  ctx.openHeadToHead({ entries: keys.map((key) => ({ key, name: key, sub: "" })), h2hPrompt: "?" }, keys);
  const played = () => Number(modal.innerHTML.match(/Apply — (\d+)/)?.[1] ?? 0);
  const press = (at, repeat = false) => { now = at; onKey({ key: "ArrowLeft", repeat }); };

  press(100); // the second tap of the one that opened the popup
  assert.equal(played(), 0);
  press(1000);
  press(1150);
  assert.equal(played(), 1);
  press(2000, true);
  assert.equal(played(), 1);
  press(3000);
  assert.equal(played(), 2);

  // Undo asks the last matchup again, picks and skips alike, until nothing is left.
  const asked = () => [...modal.innerHTML.matchAll(/data-key="(.)"/g)].map((m) => m[1]).join();
  const third = asked();
  now = 4000;
  clicks[".h2hskip"]();
  const undo = (at) => { now = at; clicks[".h2hback"](); };
  undo(5000);
  assert.equal(asked(), third);
  assert.equal(played(), 2);
  undo(5150); // a double tap takes back one answer: there is no redo
  assert.equal(played(), 2);
  undo(6000);
  assert.equal(played(), 1);
  assert.doesNotMatch(modal.innerHTML, /h2hback" disabled/);
  undo(7000);
  assert.equal(played(), 0);
  assert.match(modal.innerHTML, /h2hback" disabled/);

  // Enter on a focused button is the browser's click, so a held one has to be cancelled.
  const enterCancelled = (repeat) => {
    let cancelled = false;
    onKey({ key: "Enter", repeat, preventDefault: () => { cancelled = true; } });
    return cancelled;
  };
  assert.equal(enterCancelled(false), false);
  assert.equal(enterCancelled(true), true);

  // Android's Back closes the popup and lets go of the button.
  back();
  assert.ok(modal.gone && disarmed);
});

test("a pool list only gains the entries that were in a matchup", () => {
  let now = 0, onKey, clicks = {};
  const el = (sel) => ({ addEventListener: (_, f) => { clicks[sel] = f; }, focus: () => {} });
  const modal = { innerHTML: "", querySelector: el, querySelectorAll: () => [], contains: () => false, remove: () => {} };
  const noop = () => {};
  const ctx = vm.createContext({
    performance: { now: () => now }, asDialog: noop, onBackPress: () => ({ destroy: noop }),
    guesses: { list: ["a"] }, currentView: "x", views: { x: noop }, snapshotState: noop, pushGuesses: noop, offerUndo: noop,
    document: { activeElement: null, body: { appendChild: noop }, createElement: () => modal, addEventListener: (_, f) => { onKey = f; }, removeEventListener: noop },
  });
  vm.runInContext(app.slice(app.indexOf("const H2H_SEED_SPREAD"), app.indexOf("// A group legend")), ctx);
  const keys = [..."abcdefgh"];
  ctx.openHeadToHead({ storeKey: "list", pool: true, entries: keys.map((key) => ({ key, name: key, sub: "" })), h2hPrompt: "?" }, keys);
  const [winner, loser] = [...modal.innerHTML.matchAll(/data-key="(.)"/g)].map((m) => m[1]);
  now = 1000;
  onKey({ key: "ArrowLeft" });
  clicks["[data-apply]"]();
  const got = [...ctx.guesses.list];
  assert.deepEqual([...got].sort(), [...new Set(["a", winner, loser])].sort());
  assert.ok(got.indexOf(winner) < got.indexOf(loser));
});
