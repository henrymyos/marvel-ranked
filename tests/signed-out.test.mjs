// Signed out: no rankings anywhere, nothing saved in this browser is read or changed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { site } from "./site.mjs";

const EDITS = JSON.stringify({ movies: [{ t: "Thor", r: 9 }, { t: "Iron Man", r: 8 }], shows: [{ t: "Loki Season 1", r: 7 }], unwatched: [] });
// A shared computer: Pat's and an old signed-out board, a friend's list, a quiz score.
const SAVED = {
  marvelRankedSharedClaimed: "Pat", "marvelRankedEdits.v2:pat": EDITS, "marvelRankedGuesses.v2:pat": `{"__xmen":["Logan"]}`,
  "marvelRankedEdits.v2": EDITS, "marvelRankedGuesses.v2": `{"Loki Season 1":4}`, "marvelRankedUnseen.v1": `["Eternals"]`,
  "marvelRankedFriends.v1": `{"sam":{"name":"Sam","date":null,"movies":[{"t":"Thor","r":2}],"shows":[]}}`,
  "marvelRankedQuizBest.v1": `{"sam":{"right":9,"of":10}}`,
};
// Everything drawn into #view, one tab at a time.
function pages(s) {
  s.run(`shown = {}; page = document.createElement("div"); page.querySelectorAll = () => []; document.querySelector = ((old) => (sel) => (sel === "#view" ? page : old(sel)))(document.querySelector)`);
  s.run(`for (const v of Object.keys(views)) { page.innerHTML = ""; views[v](); shown[v] = page.innerHTML; }`);
  return s.json("shown");
}

test("signed out: every ranking tab is the prompt, with no title from any board", () => {
  const s = site(SAVED), html = pages(s);
  for (const v of ["rankings", "phases", "vs", "spiderman", "xmen", "heroes", "villains", "legacy"]) {
    assert.match(html[v], /data-signin>Enter your name</, v);
    assert.doesNotMatch(html[v], /Thor|Iron Man|Logan|Loki|class="rank"/, v);
  }
  assert.match(html.compare, /data-signin>Enter your name</);
  assert.doesNotMatch(html.compare, /Thor|Iron Man|Sam|pat \(|Henry/);
  assert.match(html.upcoming, /soonest first/);
  assert.deepEqual(s.json("[movies, shows, guesses, [...loadUnseen()], quizBest('Sam')]"), [[], [], {}, [], null]);
  assert.deepEqual(Object.fromEntries(s.mem), SAVED, "nothing saved was touched");
});

test("trying it out works, is never written down, and stays out of the name entered next", () => {
  const s = site(SAVED);
  s.run(`startTrying(); quickAnswer("Black Panther", 9); addLegacy(LEGACY_SHOWS[2].title); saveUnseen(new Set(["Eternals"])); saveFriend(store, { name: "Al", movies: [], shows: [] })`);
  const html = pages(s);
  assert.match(html.rankings, /Black Panther, number 1/);
  assert.doesNotMatch(html.rankings, /data-signin|saved in this browser/);
  assert.deepEqual(Object.fromEntries(s.mem), SAVED);
  assert.deepEqual(site(Object.fromEntries(s.mem)).json("[movies, signedOut()]"), [[], true], "gone after a reload");
  const pat = site({ ...Object.fromEntries(s.mem), marvelRankedUser: "Pat" });
  assert.deepEqual(pat.json("movies.map((m) => m.title)"), ["Thor", "Iron Man"]);
});

test("signing out clears the screen at once and keeps the board for the next sign-in", () => {
  const s = site({ ...SAVED, marvelRankedUser: "Pat" });
  assert.match(pages(s).rankings, /Thor, number 1/);
  s.run(`out = { addEventListener: (_, fn) => { out.tap = fn; } };
    document.querySelector = ((old) => (sel) => (sel === "#signout" ? out : old(sel)))(document.querySelector);
    location.reload = () => { atReload = page.innerHTML; };
    renderAccount(); views.rankings(); out.tap()`);
  assert.equal(s.json("atReload"), "");
  assert.deepEqual(Object.fromEntries(s.mem), SAVED);
  assert.deepEqual(site({ ...SAVED, marvelRankedUser: "Pat" }).json("movies.length"), 2);
});

test("a board ranked signed out before this isn't lost: the first name gets it, later names can load it", () => {
  const { marvelRankedSharedClaimed, "marvelRankedEdits.v2:pat": a, "marvelRankedGuesses.v2:pat": b, ...unclaimed } = SAVED;
  assert.match(site(unclaimed).run("gatePanel()"), /still saved\. Enter your name to get them back/);
  assert.doesNotMatch(site(SAVED).run("gatePanel()"), /still saved/);
  assert.deepEqual(site({ ...unclaimed, marvelRankedUser: "Kim" }).json("movies.map((m) => m.title)"), ["Thor", "Iron Man"]);
  const lee = site({ ...SAVED, marvelRankedUser: "Lee" });
  assert.deepEqual(lee.json("movies"), []);
  assert.deepEqual(lee.json("parseBoardText(boardText(oldGuestBoard()))"),
    { movies: [{ t: "Thor", r: 9 }, { t: "Iron Man", r: 8 }], shows: [{ t: "Loki Season 1", r: 7 }], guesses: { "Loki Season 1": 4 } });
});

test("signed out, a share link still shows the list it carries and no other", () => {
  const s = site(SAVED);
  s.run(`saveFriend(store, { ...parseShareCode(shareCode("Bob", { movies: [{ t: "Hulk", r: 1 }, { t: "Thor", r: 8 }], shows: [] }, "2026-12-26")), name: "Bob" })`);
  const { compare } = pages(s);
  assert.match(compare, /Bob \(shared 2026-12-26\)/);
  assert.match(compare, /Thor/);
  assert.doesNotMatch(compare, /Sam|pat \(|Henry|It's mine: use/);
  assert.deepEqual(Object.fromEntries(s.mem), SAVED);
});

test("with one board, Compare has no pickers or Movies/Shows switch until someone is added", () => {
  const s = site();
  s.run("startTrying()");
  assert.doesNotMatch(pages(s).compare, /data-side|data-kind/);
  s.run(`saveFriend(store, { name: "Sam", date: null, movies: [{ t: "Thor", r: 2 }], shows: [] })`);
  const { compare } = pages(s);
  assert.match(compare, /data-side="a"[\s\S]*data-side="b"[\s\S]*data-kind="shows"/);
});

test("no label promises more than a name in this browser", () => {
  const { marvelRankedSharedClaimed, ...unclaimed } = SAVED;
  for (const saved of [SAVED, unclaimed]) {
    assert.match(site(saved).run("gatePanel()"), /saved in this browser under your name, with no password.*Copy my rankings.*Paste rankings/);
  }
  const code = readFileSync(new URL("../app.js", import.meta.url), "utf8").replace(/^\s*\/\/.*$|\s\/\/ .*$/gm, "");
  assert.doesNotMatch(code, /sign(ed)?[ -](in|out|up)\b|username|\b(an|your|other) account|\bsync|\bsecure/i);
});
