// Quick rank: every answer saves, undo gives the old board back, nobody else's board moves.
import test from "node:test";
import assert from "node:assert/strict";
import { site } from "./site.mjs";

const PAT = { marvelRankedUser: "Pat", marvelRankedSharedClaimed: "Pat" };
const KEY = "marvelRankedEdits.v2:pat";
const answerAll = (n, rating = "(i) => [9, 7, 5, 3][i % 4]") =>
  `{ const f = ${rating}; for (let i = 0; i < ${n}; i++) { const u = loadUnseen(); quickAnswer(quickPool("movies").find((t) => !u.has(t)), f(i)); } }`;

test("from the example board it starts empty, in release order, and asks every movie once", () => {
  const s = site();
  assert.equal(s.json("demoMode"), true);
  const all = s.json(`quickPool("movies")`);
  assert.equal(all.length, s.json("MOVIE_META.size"));
  assert.deepEqual(all, s.json("byRelease([...MOVIE_META.values()])"));
  s.run(answerAll(10));
  const saved = JSON.parse(s.mem.get("marvelRankedEdits.v2")).movies;
  assert.deepEqual(saved.map((e) => e.t).sort(), all.slice(0, 10).sort(), "the first ten, none of the example's");
  const again = site(Object.fromEntries(s.mem));
  assert.equal(again.json("movies.length"), 10, "kept after a reload");
  assert.equal(again.json(`quickPool("movies")[0]`), all[10]);
  again.run(answerAll(all.length - 10));
  assert.deepEqual(again.json(`quickPool("movies")`), []);
});

test("each answer goes to the end of its rating", () => {
  const s = site(PAT), pool = s.json(`quickPool("movies")`);
  s.run(answerAll(6));
  assert.deepEqual(s.json("movies.map((m) => [m.rank, m.title, m.rating])"),
    [[1, pool[0], 9], [2, pool[4], 9], [3, pool[1], 7], [4, pool[5], 7], [5, pool[2], 5], [6, pool[3], 3]]);
});

test("haven't seen it: stays unranked, remembered per name, and never writes the board", () => {
  const s = site(PAT), first = s.json(`quickPool("movies")[0]`);
  s.run(`quickAnswer(${JSON.stringify(first)}, null)`);
  assert.equal(s.mem.has(KEY), false);
  const later = site(Object.fromEntries(s.mem)), sam = site({ ...Object.fromEntries(s.mem), marvelRankedUser: "Sam" });
  assert.deepEqual(later.json("[...loadUnseen()]"), [first]);
  assert.deepEqual(sam.json("[...loadUnseen()]"), []);
  later.run(`quickAnswer(${JSON.stringify(first)}, 7)`);
  assert.deepEqual(later.json("[...loadUnseen()]"), [], "rated after all");
  for (const bad of ["5", "nope", "{}", "null"]) {
    later.mem.set("marvelRankedUnseen.v1:pat", bad);
    assert.deepEqual(later.json("[...loadUnseen()]"), [], bad);
  }
});

test("worth watching next: only unseen movies, best IMDb rating first, gone once rated", () => {
  const s = site(PAT);
  s.run(`["Thor", "Iron Man", "Eternals", "Black Panther"].forEach((t) => quickAnswer(t, null)); quickAnswer("Avengers: Endgame", 9)`);
  const next = s.json("watchNext()"), rating = (t) => s.json(`IMDB[${JSON.stringify(t)}].rating`);
  assert.equal(next[0], "Iron Man");
  assert.equal(next.length, 3);
  assert.ok(!next.includes("Eternals") && rating(next[1]) >= rating(next[2]));
  s.run(`quickAnswer("Iron Man", 7)`);
  assert.ok(!s.json("watchNext()").includes("Iron Man"));
  assert.deepEqual(site().json("watchNext()"), [], "nothing before anyone answered");
});

test("undo gives back a byte-identical board, and another name's never changes", () => {
  const s = site(PAT);
  // A pool that is no longer in release order, an added legacy season and an expected rating.
  s.run(`quickAnswer("Thor", 9); quickAnswer("Black Panther", 9); placeTitle("Thor", {}); addLegacy(LEGACY_SHOWS[2].title); placeTitle(LEGACY_SHOWS[2].title, { rating: 7 });
    guesses[UPCOMING[0]] = 8; saveEdits()`);
  s.mem.set("marvelRankedEdits.v2:sam", "SAM");
  const before = Object.fromEntries(s.mem);
  s.run(`before = undoSnapshot(); ${answerAll(12)}; offerUndo(before, () => { ran = 1; }); performUndo()`);
  assert.equal(s.json("ran"), 1);
  for (const k of [KEY, "marvelRankedGuesses.v2:pat", "marvelRankedEdits.v2:sam"]) assert.equal(s.mem.get(k), before[k], k);
});

test("a snapshot can be restored twice", () => {
  const s = site(PAT);
  s.run(`addLegacy(LEGACY_SHOWS[2].title); snap = snapshotState()`);
  for (let i = 0; i < 2; i++) {
    s.run(`restoreState(snap); quickAnswer(LEGACY_SHOWS[2].title, 9); restoreState(snap)`);
    assert.deepEqual(s.json("snapshotState()"), s.json("snap"));
  }
});

test("settle the order: only neighbours with one rating, and the answers sort them", () => {
  const s = site();
  const better = "dbaecgf"; // the taste behind the answers
  const r = s.json(`(() => {
    const rating = new Map([["a", 9], ["b", 9], ["c", 9], ["d", 9], ["e", 7], ["f", 5], ["g", 5]]);
    const order = [...rating.keys()], faced = new Set(), asked = [];
    for (let p; (p = tiedPair(order, rating, faced)); ) {
      asked.push(p.join("")); faced.add(pairKey(...p));
      const i = order.indexOf(p[0]);
      if ("${better}".indexOf(p[1]) < "${better}".indexOf(p[0])) [order[i], order[i + 1]] = [order[i + 1], order[i]];
    }
    return { order: order.join(""), asked, stars: order.map((k) => rating.get(k)) };
  })()`);
  assert.equal(r.order, "dbacegf");
  assert.deepEqual(r.stars, [9, 9, 9, 9, 7, 5, 5]);
  assert.equal(new Set(r.asked).size, r.asked.length);
  assert.ok(r.asked.length <= 7, `${r.asked}`);
  assert.equal(s.json(`tiedPair([], new Map(), new Set())`), null);
});

// The popup itself, on the stub page: tap(dataset) presses one of its buttons, page() counts redraws of the board behind it.
function openPopup(saved) {
  const s = site(saved);
  s.run(`
    clock = 0; performance = { now: () => (clock += 1000) }; Image = function () {};
    redraws = 0; views.rankings = () => { redraws++; };
    const plain = document.createElement;
    document.createElement = () => {
      const modal = plain(), box = plain();
      box.addEventListener = (_, fn) => { tap = (dataset) => fn({ target: { closest: () => ({ dataset }) } }); };
      modal.querySelector = () => box;
      return modal;
    };
    openQuickRank();
    tap({ kind: "movies" });`);
  return s;
}

test("Back to zero answers over the example board: the page behind shows the empty board that was saved", () => {
  const s = openPopup();
  s.run(`tap({ answer: "0" }); tap({ answer: "4" }); tap({ back: "" }); tap({ back: "" })`);
  assert.deepEqual(JSON.parse(s.mem.get("marvelRankedEdits.v2")).movies, []);
  assert.equal(s.json("demoMode"), false);
  s.run(`tap({ close: "" })`);
  assert.equal(s.json("redraws"), 1, "or the example's rows are still there to drag");
});

test("undoing Settle the order offers its matchups again, but not ones applied earlier", () => {
  const s = openPopup(PAT);
  s.run(`for (let i = 0; i < 4; i++) tap({ answer: "0" });
    tap({ done: "" });
    openHeadToHead = (cfg, order) => { // ask one matchup, prefer the lower one, apply
      const faced = new Set(cfg.faced), pair = tiedPair(order, cfg.tied, faced), i = order.indexOf(pair[0]);
      faced.add(pairKey(...pair));
      cfg.apply(order.with(i, pair[1]).with(i + 1, pair[0]), faced);
    };
    tap({ settle: "" })`);
  const board = s.json("movies"), settled = s.json("[...settledPairs]");
  assert.equal(settled.length, 1);
  s.run(`tap({ settle: "" })`);
  assert.equal(s.json("settledPairs.size"), 2);
  s.run("performUndo()");
  assert.deepEqual(s.json("movies"), board);
  assert.deepEqual(s.json("[...settledPairs]"), settled);
});
