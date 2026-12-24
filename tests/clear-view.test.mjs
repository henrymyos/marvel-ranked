// Clearing rankings (and undoing it), placing a title from its popup, the title search and the view settings.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
// app.js whole, on a page that does nothing: every element accepts everything.
function site(saved = {}) {
  const el = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? undefined
    : k in t ? t[k] : k === "children" || k === "querySelectorAll" ? (k === "children" ? [] : () => []) : k === "contains" ? () => false : el()),
    set: (t, k, v) => { t[k] = v; return true; }, apply: () => el() });
  const mem = new Map(Object.entries(saved));
  const localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i], get length() { return mem.size; } };
  const document = { querySelector: () => el(), querySelectorAll: () => [], createElement: () => el(), addEventListener() {}, body: el() };
  const c = vm.createContext({ document, localStorage, window: { addEventListener() {} }, addEventListener() {}, navigator: {}, location: { hash: "" },
    history: {}, matchMedia: () => ({ matches: false }), setTimeout: () => 0, clearTimeout() {}, TextEncoder, TextDecoder, btoa, atob });
  for (const f of ["data.js", "releases.js", "imdb.js", "rt.js", "covers.js", "characters.js", "app.js"]) vm.runInContext(read(f), c);
  return { run: (code) => vm.runInContext(code, c), json: (code) => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, c)), mem };
}
const HENRY = { marvelRankedUser: "Henry", marvelRankedSharedClaimed: "Henry" };
const KEY = "marvelRankedEdits.v2:henry";

for (const [kind, gone] of [["movies", ["movies"]], ["shows", ["shows"]], ["both", ["movies", "shows"]]]) {
  test(`clear ${kind}: only that ranking goes, and undo brings it back exactly`, () => {
    const s = site(HENRY);
    s.run(`addLegacy(LEGACY_SHOWS[2].title); placeTitle(LEGACY_SHOWS[2].title, { rating: 7 }); placeTitle(shows[3].title, {})`);
    const before = s.json("snapshotState()"), titles = s.json("[...unrankedMovies, ...unwatchedShows].length + movies.length + shows.length");
    s.run(`clearRankings("${kind}")`);
    const after = s.json("snapshotState()"), stored = JSON.parse(s.mem.get(KEY));
    for (const list of ["movies", "shows"]) {
      assert.deepEqual(after[list], gone.includes(list) ? [] : before[list]);
      assert.deepEqual(stored[list], after[list], "saved too");
    }
    const { __legacy: was, ...others } = before.guesses, { __legacy: now, ...othersNow } = after.guesses;
    assert.deepEqual(othersNow, others, "expected ratings and roster orders stay");
    assert.deepEqual(Object.keys(now).sort(), Object.keys(was).sort(), "added legacy seasons stay added");
    assert.equal(s.json("unrankedMovies.length + unwatchedShows.length + movies.length + shows.length"), titles, "no title is lost");
    s.run("performUndo()");
    assert.deepEqual(s.json("snapshotState()"), before);
    assert.deepEqual(JSON.parse(s.mem.get(KEY)).shows, before.shows);
  });
}

test("placing a title: end of a tier, a rank with its rating, or out", () => {
  const s = site(HENRY);
  const place = (title, to) => s.json(`placeIn([["A", 9], ["B", 9], ["C", 7], ["D", 5]].map(([title, rating], i) => ({ title, rating, rank: i + 1 })), { title: "${title}" }, ${JSON.stringify(to)})`)
    .map((i) => `${i.rank}${i.title}${i.rating}`).join(" ");
  assert.equal(place("X", { rating: 9 }), "1A9 2B9 3X9 4C7 5D5");
  assert.equal(place("X", { rating: 0 }), "1A9 2B9 3C7 4D5 5X0");
  assert.equal(place("D", { rating: 10 }), "1D10 2A9 3B9 4C7");
  assert.equal(place("A", { rank: 3 }), "1B9 2C7 3A7 4D5");
  assert.equal(place("D", { rank: 1 }), "1D9 2A9 3B9 4C7");
  assert.equal(place("X", { rank: 5 }), "1A9 2B9 3C7 4D5 5X5");
  assert.equal(place("B", {}), "1A9 2C7 3D5");
});

test("the popup opens for ranked, unranked and legacy titles", () => {
  const s = site(HENRY);
  s.run(`for (const t of ["Thor", unrankedMovies[0], shows[0].title, unwatchedShows[0], LEGACY_SHOWS[5].title]) if (t) openDetail(t)`);
});

test("a pool title rated from its popup is saved, and undo puts it back", () => {
  const s = site({ marvelRankedUser: "Pat", marvelRankedSharedClaimed: "Pat" });
  const pool = s.json("unrankedMovies");
  s.run(`placeTitle("Thor", { rating: 6 })`);
  assert.deepEqual(JSON.parse(s.mem.get("marvelRankedEdits.v2:pat")).movies, [{ t: "Thor", r: 6 }]);
  assert.ok(!s.json("unrankedMovies").includes("Thor"));
  s.run("performUndo()");
  assert.deepEqual(s.json("movies"), []);
  assert.deepEqual(s.json("unrankedMovies"), pool);
});

test("view settings: today's look until changed, junk ignored, one per name", () => {
  const s = site(HENRY);
  assert.equal(s.json("viewClasses(loadViewPrefs())"), "");
  for (const bad of ["null", "5", "nope", `{"lists":"x","covers":"yes"}`]) {
    s.mem.set("marvelRankedView.v1:henry", bad);
    assert.equal(s.json("viewClasses(loadViewPrefs())"), "", bad);
  }
  s.run(`changeView({ name: "phases", type: "checkbox", checked: false })`);
  assert.equal(s.json("viewClasses(loadViewPrefs())"), "no-phases with-covers", "covers use the room the phase lists leave");
  s.run(`changeView({ name: "covers", type: "checkbox", checked: false }); changeView({ name: "lists", type: "select-one", value: "shows" })`);
  assert.equal(s.json("viewClasses(loadViewPrefs())"), "no-phases only-shows");
  const again = site({ ...Object.fromEntries(s.mem) }), pat = site({ ...Object.fromEntries(s.mem), marvelRankedUser: "Pat" });
  assert.equal(again.json("viewClasses(loadViewPrefs())"), "no-phases only-shows", "kept across visits");
  assert.equal(pat.json("viewClasses(loadViewPrefs())"), "");
  assert.equal(s.mem.has(KEY), false, "a view change never writes the board");
});

test("the title search forgives punctuation, accents and word order", () => {
  const s = site();
  const found = (q) => s.json(`[...MOVIE_META.keys(), ...ALL_SHOW_TITLES].filter((t) => titleMatches(t, ${JSON.stringify(q)}))`);
  for (const [q, title] of [["spiderman", "Spider-Man: Homecoming"], ["spider man home", "Spider-Man: Far From Home"], ["ant man", "Ant-Man"],
    ["Guardians 2", "Guardians of the Galaxy Vol. 2"], ["ms marvel", "Ms. Marvel"], ["wasp and ant", "Ant-Man and the Wasp"]])
    assert.ok(found(q).some((t) => t.startsWith(title)), `${q}: ${found(q)}`);
  assert.equal(s.json(`titleMatches("Deadpool & Wolverine", "deadpool and wolverine")`), true);
  assert.deepEqual(found("spiderman thor"), []);
  assert.equal(found("").length, s.json("MOVIE_META.size + ALL_SHOW_TITLES.size"));
  assert.equal(found("thor").length, s.json(`[...MOVIE_META.keys(), ...ALL_SHOW_TITLES].filter((t) => /thor/i.test(t)).length`));
});
