// "Your phases ranked" (Stats) and the X-Men tab's film list.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const app = read("app.js");
const grab = (re) => app.match(re)[0];
const ctx = vm.createContext({});
vm.runInContext([
  read("covers.js"),
  grab(/const avg = .*\n/),
  grab(/function phaseRanks[\s\S]*?\n}\n/),
  grab(/const XMEN_MOVIES = [\s\S]*?\n\];\n/),
  "globalThis.out = { phaseRanks, XMEN_MOVIES, COVERS };",
].join("\n"), ctx);
const { phaseRanks, XMEN_MOVIES, COVERS } = ctx.out;
const plain = (x) => JSON.parse(JSON.stringify(x));

test("phases rank by mean board place, best phase first, with best/worst film", () => {
  const board = [
    { title: "A", phase: 3 }, { title: "B", phase: 1 }, { title: "C", phase: 3 },
    { title: "D", phase: 1 }, { title: "E", phase: 2 }, { title: "F", phase: 1 },
  ];
  assert.deepEqual(plain(phaseRanks(board)), [
    { phase: 3, count: 2, average: 2, best: { title: "A", rank: 1 }, worst: { title: "C", rank: 3 } },
    { phase: 1, count: 3, average: 4, best: { title: "B", rank: 2 }, worst: { title: "F", rank: 6 } },
    { phase: 2, count: 1, average: 5, best: { title: "E", rank: 5 }, worst: { title: "E", rank: 5 } },
  ]);
  assert.deepEqual(plain(phaseRanks([])), []);
});

test("X-Men films are unique, in release order, and all have covers", () => {
  const titles = XMEN_MOVIES.map(([t]) => t);
  assert.equal(new Set(titles).size, titles.length);
  const years = plain(XMEN_MOVIES.map(([, y]) => y));
  assert.deepEqual(years, [...years].sort((a, b) => a - b));
  for (const t of titles) assert.ok(COVERS[t], `${t} has no cover`);
});
