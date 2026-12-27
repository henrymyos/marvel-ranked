// "Copy my rankings" / "Paste rankings": the text is untrusted, carries no name,
// and a paste replaces a board only when the dialog's button is pressed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const app = read("app.js");
const pick = (re) => { const m = app.match(re); assert.ok(m, `app.js no longer has ${re}`); return m[0]; };
const src = [
  /const avg = .*\n/, /const fmt = .*\n/, /const MOVIE_META = .*\n/, /const SHOW_META = .*\n/,
  /const UNWATCHED_META = .*\n/, /const LEGACY_META = [^;]*;\n/, /const ALL_SHOW_TITLES = .*\n/, /const byRelease = [^;]*;\n/,
  /const VALID_USER = .*\n/, /const LEGACY_STORE = .*\n/, /const promotedShow = [\s\S]*?\n};\n/, /const held = [\s\S]*?\n};\n/, /function applyPack[\s\S]*?\n}\n/,
  /const okRating = .*\n/, /function cleanGuesses[\s\S]*?\n}\n/, /const byRank = .*\n/,
  /const nothingToLose[\s\S]*?(?=\/\/ Guesses save on their own)/, /function snapshotState[\s\S]*?\n}\n/,
  /const SPIDERMAN_MOVIES = [^;]*;\n/, /const XMEN_MOVIES = [^;]*;\n/,
  /\/\/ ---- Copy \/ paste[\s\S]*?(?=\nconst views = \{)/,
].map(pick).join("\n");

// A page with nothing ranked; `saves` counts board writes.
const page = (extra = {}) => {
  const c = vm.createContext({ TextEncoder, TextDecoder, btoa, atob, store: { getItem: () => null },
    movies: [], shows: [], unwatchedShows: [], unrankedMovies: [], guesses: {}, legacyPromoted: {},
    EDITS_KEY: "e", GUESS_KEY: "g", account: "Pat", saves: [], oldGuestBoard: () => ({ movies: [], shows: [], guesses: {} }), offerUndo() {}, ...extra });
  c.persist = (...entries) => c.saves.push(Object.fromEntries(entries));
  for (const f of ["data.js", "characters.js"]) vm.runInContext(read(f), c);
  vm.runInContext(`${src}; Object.assign(globalThis, { ownBoard, boardText, parseBoardText, pastePreview, replaceBoard, parseShareCode, shareCode, openPasteBoard, SHARE_MAX, HENRY_: HENRY });`, c);
  return c;
};
const plain = (x) => JSON.parse(JSON.stringify(x));
const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
const henrys = () => { const c = page(); c.replaceBoard({ movies: c.HENRY_.movies, shows: c.HENRY_.shows, guesses: plain(c.HENRY_.guesses) }); return c; };

test("copy, then paste on an empty account: the whole board comes across", () => {
  const from = henrys(), to = page();
  const text = from.boardText(from.ownBoard());
  assert.match(text, /^[A-Za-z0-9_-]+$/, "survives chat apps");
  assert.ok(text.length < from.SHARE_MAX / 1.5, `a full board (${text.length}) fits well under the paste cap`);
  to.replaceBoard(to.parseBoardText(`  ${text}\n`));
  assert.deepEqual(plain(to.ownBoard()), plain(from.ownBoard()));
  assert.deepEqual(plain(to.ownBoard().movies), plain(from.HENRY_.movies));
  assert.deepEqual(plain(to.ownBoard().shows), plain(from.HENRY_.shows));
  const { "Shang-Chi 2": renamed, ...known } = plain(from.HENRY_.guesses); // an old spelling no tab shows
  assert.deepEqual(plain(to.ownBoard().guesses), known, "expected ratings and every roster order");
  assert.equal(to.saves[0].e, from.saves[0].e, "what is saved is the same too");
});

test("a saved board with an unknown title, bad rating or repeat keeps the rest", () => {
  const c = page();
  vm.runInContext("globalThis.load = applyPack", c);
  c.load({
    movies: [{ t: "Iron Man", r: 8 }, { t: "Renamed Since", r: 9 }, { t: "Thor", r: 6 }, { t: "Thor", r: 2 }, { t: "Iron Man 2", r: 11 }, null],
    shows: [{ t: "Loki Season 1", r: 9 }, { t: "Gone Season 1", r: 4 }],
    unwatched: ["Loki Season 1", "Wonder Man", "Wonder Man"],
  });
  assert.deepEqual(plain(c.ownBoard().movies), [{ t: "Iron Man", r: 8 }, { t: "Thor", r: 6 }]);
  assert.deepEqual(plain(c.movies.map((m) => m.rank)), [1, 2]);
  assert.deepEqual(plain(c.ownBoard().shows), [{ t: "Loki Season 1", r: 9 }]);
  assert.equal(c.unwatchedShows.filter((t) => t === "Wonder Man").length, 1);
  assert.ok(!c.unwatchedShows.includes("Loki Season 1"));
  assert.ok(c.unrankedMovies.some((t) => (t.title ?? t) === "Iron Man 2"));
});

test("an added but unranked legacy season comes across", () => {
  const to = page(), t = vm.runInContext("LEGACY_SHOWS[3].title", to);
  to.replaceBoard(to.parseBoardText(encode({ v: 1, m: [["Iron Man", 8]], s: [], g: { __legacy: { [t]: null } } })));
  assert.equal(to.unwatchedShows[0], t);
  assert.match(to.pastePreview(to.ownBoard(), to.ownBoard()), /1 added legacy season/);
});

test("the copied text holds rankings only: no name, date or stray keys", () => {
  const c = henrys();
  c.guesses.token = "secret"; c.guesses["my note"] = 7;
  const raw = JSON.parse(Buffer.from(c.boardText(c.ownBoard()), "base64url"));
  assert.deepEqual(Object.keys(raw), ["v", "m", "s", "g"]);
  assert.ok(!/Pat|secret|my note/.test(JSON.stringify(raw)));
});

test("bad text is refused", () => {
  const c = page();
  for (const bad of ["", "   ", "hello world", "<script>alert(1)</script>", "Iron Man 8", "null", encode(null), encode([1]), encode({ v: 2, m: [["Iron Man", 8]] }),
    encode({ v: 1 }), encode({ v: 1, m: "Iron Man", s: 4, g: "x" }), encode({ v: 1, m: [["Not a film", 8]], s: [], g: { nope: 3 } }),
    henrys().boardText(henrys().ownBoard()).slice(0, -40), "A".repeat(c.SHARE_MAX + 1)])
    assert.equal(c.parseBoardText(bad), null, bad.slice(0, 40));
});

test("unknown titles, bad ratings, duplicates and unknown characters are dropped", () => {
  const c = page(), evil = "<img src=x onerror=alert(1)>";
  const got = plain(c.parseBoardText(encode({ v: 1, m: [["Iron Man", 8], [evil, 5], ["Thor", 11], ["Iron Man", 2]], s: [["WandaVision", 9], [evil, 1]],
    g: { [evil]: 5, __evil: ["Iron Man"], __heroes: ["Iron Man", evil, "Iron Man", 7], __xmen: "Logan", __villains: 5, Loki: 99,
      "X-Men (2000)": ["Iron Man"], __legacy: { [evil]: 4 }, "__proto__x": 3 } })));
  assert.deepEqual(got, { movies: [{ t: "Iron Man", r: 8 }], shows: [{ t: "WandaVision", r: 9 }], guesses: { __heroes: ["Iron Man"], __legacy: {} } });
});

test("a share link pastes too, and leaves expected ratings and roster orders alone", () => {
  const c = henrys(), before = plain(c.guesses);
  const got = c.parseBoardText(`https://example.test/#add=${c.shareCode("Bob", { movies: [{ t: "Iron Man", r: 1 }], shows: [] }, "2026-12-24")}`);
  c.replaceBoard(got);
  assert.equal(c.movies.length, 1);
  delete before.__legacy; // follows the ranked shows
  assert.deepEqual(plain(c.guesses), before);
});

test("copied text also works in Compare's add form", () => {
  const c = henrys(), got = plain(c.parseShareCode(c.boardText(c.ownBoard())));
  assert.equal(got.name, "");
  assert.equal(got.movies.length, c.HENRY_.movies.length);
  assert.equal(got.guesses, undefined);
});

test("the preview says what was found and what goes", () => {
  const c = page(), one = { movies: [{ t: "Iron Man", r: 8 }], shows: [], guesses: {} };
  assert.equal(c.pastePreview(one, c.ownBoard()), "Found 1 movie. Nothing is ranked here yet, so nothing is replaced.");
  const h = henrys(), mine = h.ownBoard(), n = mine.movies.length + mine.shows.length;
  assert.ok(c.pastePreview(one, mine).startsWith(`Found 1 movie. This will replace your ${n} rankings here (`));
  assert.match(c.pastePreview(one, mine), /4 character or franchise lists, \d+ expected ratings\)\.$/);
  assert.equal(c.pastePreview(one, { ...one, movies: [], guesses: { Loki: 3 } }), "Found 1 movie. This will replace your 1 expected rating here.");
});

test("pasting changes nothing until the button is pressed; bad text keeps it disabled", () => {
  const c = henrys(), els = {};
  const el = () => ({ value: "", textContent: "", disabled: true, h: {}, addEventListener(t, f) { this.h[t] = f; }, focus() {}, select() {} });
  const modal = { ...el(), querySelector: (s) => (els[s] ??= el()), remove() { this.gone = true; } };
  Object.assign(c, { document: { ...el(), activeElement: null, createElement: () => modal, body: { appendChild() {} }, removeEventListener() {} },
    asDialog() {}, onBackPress: () => ({ destroy() {} }), views: { rankings() {} }, currentView: "rankings", $: () => null });
  c.saves.length = 0;
  const before = plain(c.ownBoard());
  c.openPasteBoard();
  const box = els.textarea, go = els["[data-replace]"], type = (v) => { box.value = v; box.h.input(); };
  type("nonsense");
  assert.equal(go.disabled, true);
  assert.match(els["[role=status]"].textContent, /isn't a copied/);
  type(encode({ v: 1, m: [["Thor", 4]], s: [], g: {} }));
  assert.equal(go.disabled, false);
  assert.equal(go.textContent, "Replace my rankings");
  assert.deepEqual(plain(c.ownBoard()), before);
  assert.equal(c.saves.length, 0, "a preview saves nothing");
  go.h.click();
  assert.deepEqual(plain(c.ownBoard()), { movies: [{ t: "Thor", r: 4 }], shows: [], guesses: {} });
  assert.equal(c.saves.length, 1);
  assert.ok(modal.gone);
});
