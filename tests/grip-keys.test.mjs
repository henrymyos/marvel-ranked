// Arrow keys on a drag handle: one step at a time, across lists only at the ends,
// and a tier line never jumps another tier line.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const src = app.slice(app.indexOf("function moveRow("), app.indexOf("// Rows drag freely across"));
const moveRow = new Function(`${src}; return moveRow;`)();

const list = (...names) => {
  const l = { kids: [] };
  const put = (row, i) => { const from = row.parentElement; from.kids.splice(from.kids.indexOf(row), 1); row.parentElement = l; l.kids.splice(i(), 0, row); };
  l.append = (row) => put(row, () => l.kids.length);
  l.prepend = (row) => put(row, () => 0);
  l.kids = names.map((n) => ({
    n, parentElement: l,
    dataset: /^\d+$/.test(n) ? { tier: n } : { title: n },
    classList: { contains: (c) => c === "fixed" && n === "10" },
    get nextElementSibling() { const k = this.parentElement.kids; return k[k.indexOf(this) + 1] ?? null; },
    get previousElementSibling() { const k = this.parentElement.kids; return k[k.indexOf(this) - 1] ?? null; },
    after(row) { put(row, () => l.kids.indexOf(this) + 1); },
    before(row) { put(row, () => l.kids.indexOf(this)); },
  }));
  l.row = (n) => l.kids.find((k) => k.n === n);
  l.now = () => l.kids.map((k) => k.n).join(" ");
  return l;
};

test("rows step past neighbours and tier lines, and stop under the 10 line", () => {
  const a = list("10", "Iron Man", "9", "Thor");
  assert.equal(moveRow(a.row("Thor"), [a], false), true);
  assert.equal(a.now(), "10 Iron Man Thor 9");
  assert.equal(moveRow(a.row("Iron Man"), [a], false), false);
  assert.equal(moveRow(a.row("9"), [a], false), true);
  assert.equal(a.now(), "10 Iron Man 9 Thor");
});

test("tier lines don't cross each other or leave the ranked list", () => {
  const a = list("10", "9", "8", "Thor"), pool = list("Hulk");
  assert.equal(moveRow(a.row("9"), [a, pool], true), false);
  assert.equal(moveRow(a.row("8"), [a, pool], true), true);
  assert.equal(moveRow(a.row("8"), [a, pool], true), false);
  assert.equal(a.now(), "10 9 Thor 8");
});

test("the end of the ranked list leads to the pool, and any pool row leads back", () => {
  const a = list("10", "Thor"), pool = list("Hulk", "Ant-Man");
  assert.equal(moveRow(a.row("Thor"), [a, pool], true), true);
  assert.equal(pool.now(), "Thor Hulk Ant-Man");
  assert.equal(moveRow(pool.row("Ant-Man"), [a, pool], false), true);
  assert.equal(a.now(), "10 Ant-Man");
  assert.equal(moveRow(pool.row("Hulk"), [a, pool], true), false);
});
