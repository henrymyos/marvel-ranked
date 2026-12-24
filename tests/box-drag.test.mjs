// The whole box drags: a mouse after a few pixels, a finger after holding still. A swipe
// scrolls, a tap stays a tap, and only a real move saves.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const src = app.slice(app.indexOf("function moveRow("), app.indexOf("// An upcoming title with a pick-your-own"));

// One 40px-tall column of rows; `searching` = the find box has text in it.
function board(names, { searching = false } = {}) {
  const win = {}, timers = new Map();
  let id = 0;
  const env = {
    window: { addEventListener: (t, f) => { win[t] = f; }, removeEventListener: (t, f) => { if (win[t] === f) delete win[t]; } },
    setTimeout: (f, ms) => { timers.set(++id, { f, ms }); return id; }, clearTimeout: (n) => timers.delete(n),
    navigator: {}, requestAnimationFrame: () => 1, cancelAnimationFrame() {}, performance: { now: () => 0 },
    $: () => null, currentView: "v", views: { v() { b.redraws++; } },
  };
  const list = { isConnected: true, on: {}, closest: () => (searching ? {} : null), addEventListener(t, f) { this.on[t] = f; },
    getBoundingClientRect: () => ({ top: 0, bottom: names.length * 40 }),
    insertBefore(row, next) { this.children.splice(this.children.indexOf(row), 1); this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, row); } };
  list.children = names.map((n) => ({ n, dataset: { title: n }, parentElement: list, cls: new Set(),
    classList: { contains: () => false, add(c) { b.row(n).cls.add(c); }, remove(c) { b.row(n).cls.delete(c); } },
    get nextElementSibling() { return list.children[list.children.indexOf(this) + 1] ?? null; },
    getBoundingClientRect() { const top = list.children.indexOf(this) * 40; return { top, height: 40, left: 0, width: 300 }; } }));
  const b = { saves: 0, redraws: 0, row: (n) => list.children.find((r) => r.n === n), order: () => list.children.map((r) => r.n).join(" "),
    down(n, y, pointerType, extra = {}) {
      this.type = pointerType;
      list.on.pointerdown({ target: { closest: (s) => (s === "[data-drag]" ? this.row(n) : null) }, button: 0, isPrimary: true, pointerId: 1, pointerType, clientX: 50, clientY: y, ...extra });
    },
    move(y, x = 50) { win.pointermove?.({ pointerId: 1, buttons: 1, clientX: x, clientY: y }); },
    up(type = "pointerup") { win[type]?.({ type, pointerId: 1 }); },
    hold() { for (const [k, t] of [...timers]) if (t.ms >= 200) { timers.delete(k); t.f(); } },
    clickEaten: () => !!win.click,
    pageHeld() { let held = false; list.on.touchmove({ preventDefault() { held = true; } }); return held; } };
  new Function(...Object.keys(env), `${src}; return makeDraggable;`)(...Object.values(env))([list], () => { b.saves++; });
  return b;
}

test("mouse: pressing anywhere on the box and moving drags it", () => {
  const b = board(["A", "B", "C"]);
  b.down("A", 20, "mouse"); b.move(22);
  assert.ok(!b.row("A").cls.has("dragging"), "a shaky click is not a drag");
  b.move(110); b.up();
  assert.equal(b.order(), "B C A");
  assert.equal(b.saves, 1);
  assert.ok(b.clickEaten(), "letting go doesn't open the popup");
});

test("touch: hold, then drag; the page stays still meanwhile", () => {
  const b = board(["A", "B", "C"]);
  b.down("C", 100, "touch");
  assert.equal(b.pageHeld(), false);
  b.hold();
  assert.equal(b.pageHeld(), true);
  b.move(5); b.up();
  assert.equal(b.order(), "C A B");
  assert.equal(b.saves, 1);
  assert.equal(b.pageHeld(), false, "scrolling works again after the drop");
});

test("touch: a swipe scrolls and never drags, even if the finger then rests", () => {
  const b = board(["A", "B", "C"]);
  b.down("A", 20, "touch"); b.move(60); b.hold(); b.move(110); b.up();
  assert.equal(b.order(), "A B C");
  assert.equal(b.saves, 0);
  assert.equal(b.pageHeld(), false);
});

test("a tap or a hold without moving saves nothing", () => {
  const b = board(["A", "B", "C"]);
  b.down("B", 60, "mouse"); b.up();
  assert.ok(!b.clickEaten(), "a click still opens the popup");
  b.down("B", 60, "touch"); b.hold(); b.up();
  assert.equal(b.saves, 0);
  assert.ok(!b.row("B").cls.has("dragging"));
});

test("an interrupted drag is thrown away, and the next one works", () => {
  const b = board(["A", "B", "C"]);
  b.down("A", 20, "mouse"); b.move(110); b.up("pointercancel");
  assert.equal(b.saves, 0);
  assert.equal(b.redraws, 1);
  b.down("B", 20, "mouse"); b.move(100); b.up();
  assert.equal(b.saves, 1);
});

test("no drag from a second finger, the right button, or while searching", () => {
  for (const extra of [{ isPrimary: false }, { button: 2 }]) {
    const b = board(["A", "B", "C"]);
    b.down("A", 20, "mouse", extra); b.move(110); b.up();
    assert.equal(b.order(), "A B C");
  }
  const b = board(["A", "B", "C"], { searching: true });
  b.down("A", 20, "mouse"); b.move(110); b.up();
  assert.equal(b.order(), "A B C");
});
