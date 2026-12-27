// A ranked title this copy of the site doesn't know (a new release on a device a day behind,
// an old offline copy, a rename) isn't shown, but no save may drop it.
import test from "node:test";
import assert from "node:assert/strict";
import { site } from "./site.mjs";

const KEY = "marvelRankedEdits.v2:pat";
const NEW = { t: "Next Week's Film", r: 8 }, NEW_SHOW = { t: "Next Week's Show Season 1", r: 9 };
const movies = [{ t: "Iron Man", r: 9 }, { t: "Thor", r: 8 }, NEW, { t: "Iron Man 2", r: 8 }, { t: "The Incredible Hulk", r: 5 }];
const board = (b = { movies, shows: [NEW_SHOW, { t: "Loki Season 1", r: 9 }] }) => {
  const s = site({ marvelRankedUser: "Pat", marvelRankedSharedClaimed: "Pat", [KEY]: JSON.stringify({ unwatched: [], ...b }) });
  return Object.assign(s, { stored: () => JSON.parse(s.mem.get(KEY)) });
};

test("an edit saves an unknown title back in its place, without showing it", () => {
  const s = board();
  assert.equal(s.run("movies.length"), 4);
  s.run(`placeTitle("Black Panther", { rating: 5 })`);
  assert.deepEqual(s.stored().movies.slice(0, 4), movies.slice(0, 4));
  assert.deepEqual(s.stored().shows, [NEW_SHOW, { t: "Loki Season 1", r: 9 }]);
  assert.ok(!JSON.stringify(s.json("ownBoard()")).includes("Next Week"));
});

test("once the title is known, it is ranked where it was", () => {
  const s = board();
  s.run(`saveEdits(); MOVIE_META.set("Next Week's Film", { title: "Next Week's Film", type: "movie", release: 999 });
    applyPack(JSON.parse(store.getItem(EDITS_KEY)))`);
  assert.deepEqual(s.json("packOf(movies)"), movies);
  s.run("saveEdits()");
  assert.deepEqual(s.stored().movies, movies);
});

test("after bigger edits it stays among titles with its rating", () => {
  const s = board();
  s.run(`movies.splice(0, 4, { ...MOVIE_META.get("Thor"), rating: 3, rank: 1 }); saveEdits()`);
  assert.deepEqual(s.stored().movies, [NEW, { t: "Thor", r: 3 }]);
});

test("clearing or replacing the board takes it too, and Undo brings it back", () => {
  for (const change of [`clearRankings("both")`, `replaceBoard({ movies: [{ t: "Thor", r: 4 }], shows: [] })`]) {
    const s = board();
    s.run(change);
    assert.ok(!s.mem.get(KEY).includes("Next Week"), change);
    s.run("performUndo()");
    assert.deepEqual(s.stored().movies, movies, change);
    assert.deepEqual(s.stored().shows[0], NEW_SHOW, change);
  }
});

test("a share link can't replace a board that only holds unknown titles", () => {
  assert.equal(board({ movies: [NEW], shows: [] }).run("nothingToLose()"), false);
});
