// The stats tiles for a visitor who has only just started ranking.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const grab = (re) => app.match(re)[0];
const ctx = vm.createContext({});
vm.runInContext([
  "let movies = [], shows = [];",
  grab(/const avg = .*\n/), grab(/const fmt = .*\n/),
  grab(/const RATING_COLORS = [\s\S]*?\n\];\n/), grab(/const statsFilter = .*\n/), grab(/const filterSets = .*\n/),
  ...["mixHex", "contrast", "ratingColor", "statTile", "renderStats"].map((f) => grab(new RegExp(`function ${f}\\([\\s\\S]*?\\n}\\n`))),
  "const timelineChart = () => '', segControl = () => '', streaksPanel = () => '', gradingPanel = () => '';",
  "const columnChart = ({ groups }) => groups[0].cols.map((c) => c.tip).join('|');",
  "globalThis.stats = (xs) => { movies = xs; return renderStats(); };",
].join("\n"), ctx);

const film = (title, phase, year, rating) => ({ title, phase, year, rating });

test("one phase and year rated: no worst tile that repeats the best", () => {
  const html = ctx.stats([film("Iron Man", 1, 2008, 8)]);
  assert.match(html, /Best phase/);
  assert.doesNotMatch(html, /Worst/);
});

test("two phases rated: both ends show, and a skipped year isn't called empty of releases", () => {
  const html = ctx.stats([film("Iron Man", 1, 2008, 8), film("Iron Man 3", 2, 2013, 5)]);
  assert.match(html, /Best phase[\s\S]*Phase 1[\s\S]*Worst phase[\s\S]*Phase 2/);
  assert.match(html, /2011 — nothing rated/);
});

test("one film is one film", () => {
  assert.match(ctx.stats([film("Iron Man", 1, 2008, 8)]), /Movie average[\s\S]*1 film</);
});
