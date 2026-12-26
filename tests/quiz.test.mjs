// "How well do you know me?": which pairs it asks, and what a quiz link may do.
import test from "node:test";
import assert from "node:assert/strict";
import { site } from "./site.mjs";

const s = site();

test("pairs: far apart first, never closer than 3 places, never the same two twice", () => {
  for (let n = 0; n <= 60; n++) for (let run = 0; run < 5; run++) {
    const pairs = s.json(`quizPairs(${n})`), gaps = pairs.map(([a, b]) => b - a);
    const possible = n > 3 ? ((n - 3) * (n - 2)) / 2 : 0;
    assert.equal(pairs.length, Math.min(10, possible), `${n} titles`);
    assert.equal(new Set(pairs.map(String)).size, pairs.length);
    assert.ok(pairs.every(([a, b]) => a >= 0 && b < n && b - a >= 3), `${n}: ${gaps}`);
    assert.deepEqual(gaps, [...gaps].sort((x, y) => y - x));
    if (n > 12) assert.ok(gaps[0] >= 12, `${n}: starts at ${gaps[0]}`);
    if (n >= 24) {
      assert.ok(gaps.at(-1) <= 5, `${n}: ends at ${gaps.at(-1)}`);
      assert.ok(new Set(pairs.flat()).size >= 17, "titles hardly repeat on a long list");
    }
  }
});

test("the longer list is used, and 8 titles are needed", () => {
  const len = (m, sh) => s.json(`quizList({ movies: Array(${m}).fill(0), shows: Array(${sh}).fill(1) })`)?.length ?? null;
  assert.equal(len(8, 0), 8);
  assert.equal(len(7, 7), null);
  assert.equal(len(9, 12), 12);
});

test("a quiz link carries the same code as a share link; junk doesn't read", () => {
  const code = s.run(`shareCode("Henry", cleanBoard(HENRY), "2026-12-26")`);
  const got = s.json(`parseShareCode("#quiz=${code}")`);
  assert.equal(got.name, "Henry");
  assert.deepEqual(got, s.json(`parseShareCode("#add=${code}")`));
  for (const bad of ["#quiz=", "#quiz=abc", `#quiz=${code.slice(0, 200)}`]) assert.equal(s.json(`parseShareCode(${JSON.stringify(bad)})`), null, bad);
});

test("the best score is kept per person and only goes up; stored junk is ignored", () => {
  const q = site({ marvelRankedUser: "Pat", marvelRankedSharedClaimed: "Pat" });
  const before = new Map(q.mem);
  q.run(`saveQuizBest("Henry", 6, 10); saveQuizBest("henry", 4, 10); saveQuizBest("Sam", 2, 10)`);
  assert.deepEqual(q.json(`[quizBest("HENRY"), quizBest("Sam"), quizBest("constructor")]`), [{ right: 6, of: 10 }, { right: 2, of: 10 }, null]);
  assert.deepEqual([...q.mem.keys()].filter((k) => !before.has(k)), ["marvelRankedQuizBest.v1"]);
  for (const bad of ["[]", "5", "nope", `{"henry":{"right":"<b>","of":10}}`, `{"henry":{"right":99,"of":10}}`]) {
    q.mem.set("marvelRankedQuizBest.v1", bad);
    assert.equal(q.json(`quizBest("Henry")`), null, bad);
  }
});
