// The vs tab for a visitor who has ranked a single film, or scored every film the same.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const app = read("app.js");
const grab = (re) => app.match(re)[0];
const view = { innerHTML: "", querySelectorAll: () => [] };
const ctx = vm.createContext({ $: () => view });
vm.runInContext([
  read("imdb.js"), read("rt.js"),
  "let movies = [];",
  grab(/const avg = .*\n/), grab(/const fmt = .*\n/),
  grab(/const RATING_COLORS = [\s\S]*?\n\];\n/),
  ...["mixHex", "contrast", "ratingColor", "statTile"].map((f) => grab(new RegExp(`function ${f}[\\s\\S]*?\\n}\\n`))),
  app.slice(app.indexOf("function vsRow("), app.indexOf("// The pre-Disney+ era")),
  "globalThis.render = (id, xs) => { movies = xs; renderVsSource(id); };",
].join("\n"), ctx);

const film = (title, rating) => ({ title, rating });
for (const id of ["imdb", "rt", "rtAud"]) {
  test(`${id}: one ranked film, or equal scores, never shows NaN`, () => {
    for (const board of [[film("Iron Man", 8)], [film("Iron Man", 7), film("Thor", 7), film("Eternals", 7)]]) {
      ctx.render(id, board);
      assert.match(view.innerHTML, /Correlation/);
      assert.doesNotMatch(view.innerHTML, /NaN|Infinity/);
    }
  });
}
