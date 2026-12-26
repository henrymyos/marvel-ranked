// A friend's list is only in this browser: removing or replacing it has to be undoable.
import test from "node:test";
import assert from "node:assert/strict";
import { site } from "./site.mjs";

const KEY = "marvelRankedFriends.v1", EDITS = "marvelRankedEdits.v2:pat";
const start = () => {
  const s = site({
    marvelRankedUser: "Pat", marvelRankedSharedClaimed: "Pat",
    [EDITS]: JSON.stringify({ movies: [{ t: "Thor", r: 8 }], shows: [], unwatched: [] }),
    [KEY]: JSON.stringify({ sam: { name: "Sam", date: "2026-12-01", movies: [{ t: "Iron Man", r: 9 }], shows: [] } }),
  });
  s.run(`currentView = "compare"`);
  return s;
};

test("undo brings back a removed friend, and leaves the board alone", () => {
  const s = start(), before = s.mem.get(KEY), board = s.mem.get(EDITS);
  s.run(`changeFriend("Sam", () => removeFriend(store, "Sam"))`);
  assert.equal(s.mem.get(KEY), "{}");
  s.run("performUndo()");
  assert.equal(s.mem.get(KEY), before);
  assert.equal(s.mem.get(EDITS), board);
});

test("undo brings back the list a newer link replaced; a new friend offers none", () => {
  const s = start(), before = s.mem.get(KEY);
  s.run(`changeFriend("sam", () => saveFriend(store, { name: "sam", date: null, movies: [{ t: "Thor", r: 1 }], shows: [] }))`);
  assert.notEqual(s.mem.get(KEY), before);
  s.run("performUndo()");
  assert.equal(s.mem.get(KEY), before);
  s.run(`changeFriend("Ana", () => saveFriend(store, { name: "Ana", date: null, movies: [{ t: "Thor", r: 1 }], shows: [] }))`);
  assert.equal(s.run("undoState"), null);
});
