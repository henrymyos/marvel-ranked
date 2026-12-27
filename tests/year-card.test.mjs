// "Your year in Marvel": movies and shows of one year on one list.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const grab = (re) => app.match(re)[0];
const ctx = vm.createContext({});
vm.runInContext([
  "let movies = [], shows = [];",
  grab(/const byRank = .*\n/), grab(/const ratedYears = .*\n/), grab(/const defaultYear = .*\n/), grab(/function yearList\([\s\S]*?\n}\n/),
  "globalThis.set = (m, s) => { movies = m; shows = s; };",
  "globalThis.years = () => ratedYears().join(); globalThis.first = () => defaultYear(ratedYears()); globalThis.list = (y) => yearList(y).map((i) => `${i.rank} ${i.title}`).join();",
].join("\n"), ctx);

test("a year mixes movies and shows by rating, ties keep each list's own order", () => {
  ctx.set(
    [{ title: "B", rank: 2, rating: 8, year: 2026 }, { title: "A", rank: 1, rating: 8, year: 2026 }, { title: "Old", rank: 3, rating: 10, year: 2008 }],
    [{ title: "Show", rank: 1, rating: 9, year: 2026 }, { title: "Tied show", rank: 2, rating: 8, year: 2026 }, { title: "No year", rank: 3, rating: 1 }],
  );
  assert.equal(ctx.years(), "2026,2008");
  assert.equal(ctx.list(2026), "1 Show,2 A,3 B,4 Tied show");
});

test("a year opens once three titles are rated, so one January show doesn't replace last year", () => {
  const of = (year, n) => Array.from({ length: n }, (_, i) => ({ title: `${year} ${i}`, rank: i + 1, rating: 7, year }));
  ctx.set(of(2026, 5), of(2027, 1));
  assert.equal(ctx.first(), 2026);
  ctx.set([...of(2026, 5), ...of(2027, 1)], of(2027, 2));
  assert.equal(ctx.first(), 2027);
  ctx.set(of(2008, 1), of(2027, 1)); // nothing has three yet
  assert.equal(ctx.first(), 2027);
});

// The other tests only run pieces of app.js, so a stray bracket passed them all.
test("app.js parses", () => { new vm.Script(app); });
