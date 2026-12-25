// Compare tab: share codes are untrusted input, comparing only reads, and the
// one thing it saves (pasted snapshots) can never land on anyone's own board.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const app = read("app.js");
const pick = (re) => { const m = app.match(re); assert.ok(m, `app.js no longer has ${re}`); return m[0]; };
const section = pick(/\/\/ ---- Compare[\s\S]*?(?=\nconst views = \{)/);
const helpers = [
  /const avg = .*\n/, /const fmt = .*\n/, /const MOVIE_META = .*\n/, /const SHOW_META = .*\n/,
  /const UNWATCHED_META = .*\n/, /const LEGACY_META = [^;]*;\n/, /const ALL_SHOW_TITLES = .*\n/,
  /const VALID_USER = .*\n/, /const boardKeys = [\s\S]*?\n};\n/, /const CLAIMED_KEY = .*\n/, /function claimSharedBoard[\s\S]*?\n}\n/,
  /const okRating = .*\n/, /const byRank = .*\n/,
].map(pick).join("");

const ctx = vm.createContext({ TextEncoder, TextDecoder, btoa, atob });
vm.runInContext(read("data.js"), ctx);
vm.runInContext(`${helpers}${section};
  Object.assign(globalThis, { cleanBoard, shareCode, parseShareCode, loadFriends, saveFriend, removeFriend,
    comparePeople, compareRows, compareSummary, claimSharedBoard, esc, FRIENDS_KEY, SHARE_MAX, HENRY_: HENRY });`, ctx);
const C = ctx;
const plain = (x) => JSON.parse(JSON.stringify(x));

const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return {
    m,
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
};
// A store that fails the test on any write.
const readOnly = (init) => {
  const s = memStore(init);
  s.setItem = s.removeItem = (k) => assert.fail(`compare wrote ${k}`);
  return s;
};

const henry = { movies: C.HENRY_.movies, shows: C.HENRY_.shows };
const boards = () => ({
  "marvelRankedEdits.v2:henry": JSON.stringify({ movies: henry.movies.slice(0, 5), shows: [] }),
  "marvelRankedGuesses.v2:henry": "{}",
  "marvelRankedEdits.v2:james": JSON.stringify({ movies: [...henry.movies].reverse().slice(0, 8), shows: henry.shows.slice(0, 3) }),
  "marvelRankedEdits.v2": JSON.stringify({ movies: [], shows: [] }),
});

test("a share link round-trips a board, name and date", () => {
  const code = C.shareCode("Henry", henry, "2026-12-09");
  assert.match(code, /^[A-Za-z0-9_-]+$/, "URL-safe");
  for (const text of [code, `add=${code}`, `https://marvel-ranked-two.vercel.app/#add=${code}`, `  ${code}\n`]) {
    const got = plain(C.parseShareCode(text));
    assert.equal(got.name, "Henry");
    assert.equal(got.date, "2026-12-09");
    assert.deepEqual(got.movies, plain(henry.movies));
    assert.deepEqual(got.shows, plain(henry.shows));
  }
  assert.ok(`https://marvel-ranked-two.vercel.app/#add=${code}`.length < 6000, "a full board's link stays short enough to paste");
});

const encode = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");

test("pasted codes are untrusted: unknown titles, bad ratings, duplicates and script are dropped", () => {
  const evil = "<img src=x onerror=alert(1)>";
  const got = plain(C.parseShareCode(encode({
    v: 1, n: evil, d: "<b>",
    m: [["Iron Man", 8], [evil, 5], ["Thor", 11], ["Thor", 4.5], ["Iron Man", 2], ["Hulk", "7"], ["The Incredible Hulk", 6]],
    s: [["WandaVision", 9], [evil, 9], ["Loki", -1]],
  })));
  assert.deepEqual(got.movies, [{ t: "Iron Man", r: 8 }, { t: "The Incredible Hulk", r: 6 }]);
  assert.deepEqual(got.shows, [{ t: "WandaVision", r: 9 }]);
  assert.equal(got.name, "", "a name that isn't a valid username is dropped");
  assert.equal(got.date, null);
});

test("garbage, empty and oversized pastes are refused", () => {
  for (const bad of ["", "hello world", "<script>alert(1)</script>", "#add=!!!", encode({ v: 2, m: [["Iron Man", 8]] }),
    encode({ v: 1, m: [], s: [] }), encode([1, 2]), encode({ v: 1, m: "Iron Man" }),
    "A".repeat(C.SHARE_MAX + 1)])
    assert.equal(C.parseShareCode(bad), null, bad.slice(0, 40));
  assert.equal(C.parseShareCode(encode({ v: 1, m: Array(5000).fill(["Iron Man", 8]) })), null, "too long to paste");
});

test("big lists are capped before they are walked", () => {
  const big = C.cleanBoard({ movies: [...Array(1000).fill({ t: "nope", r: 1 }), { t: "Iron Man", r: 8 }] });
  assert.equal(big.movies.length, 0, "entries past the cap are ignored");
});

test("comparing only reads storage", () => {
  const s = readOnly({ ...boards(), [C.FRIENDS_KEY]: JSON.stringify({ bob: { name: "Bob", date: "2026-12-01", movies: henry.movies.slice(0, 4), shows: [] } }) });
  for (const me of ["Henry", "James", null]) {
    const people = C.comparePeople(s, me, { movies: [], shows: [] });
    for (const a of people) for (const b of people) for (const k of ["movies", "shows"])
      C.compareSummary(C.compareRows(a.board[k], b.board[k]));
    C.loadFriends(s);
  }
});

test("the people list: you first, other names read-only, Henry's published list, snapshots", () => {
  const s = memStore({ ...boards(), [C.FRIENDS_KEY]: JSON.stringify({ bob: { name: "Bob", date: "2026-12-01", movies: [{ t: "Iron Man", r: 7 }] } }) });
  const mine = { movies: [{ t: "Thor", r: 5 }], shows: [] };
  const ids = (me) => plain(C.comparePeople(s, me, mine).map((p) => p.id));
  assert.deepEqual(ids("James"), ["me", "local:henry", "henry", "friend:bob"]);
  assert.deepEqual(ids("Henry"), ["me", "local:james", "friend:bob"], "Henry isn't offered his own published list");
  assert.equal(C.comparePeople(s, "James", mine)[0].board, mine, "only your own board is the live one");
  s.setItem("marvelRankedEdits.v2:<img onerror=x>", "{}");
  assert.ok(!ids(null).some((id) => id.includes("<")), "names that aren't usernames are skipped");
});

test("adding a snapshot never touches anyone's own board, even under the same name", () => {
  const s = memStore(boards());
  const before = new Map(s.m);
  const snap = C.parseShareCode(C.shareCode("Henry", { movies: [{ t: "Iron Man", r: 0 }], shows: [] }, "2026-12-09"));
  C.saveFriend(s, snap);
  C.saveFriend(s, { ...snap, name: "james" });
  C.removeFriend(s, "nobody");
  for (const [k, v] of before) assert.equal(s.getItem(k), v, `${k} unchanged`);
  assert.deepEqual([...s.m.keys()].filter((k) => !before.has(k)), [C.FRIENDS_KEY]);
});

test("a newer snapshot with the same name replaces the old one; remove drops it", () => {
  const s = memStore();
  const snap = (date, r) => ({ name: "James", date, movies: [{ t: "Iron Man", r }], shows: [] });
  C.saveFriend(s, snap("2026-12-01", 3));
  C.saveFriend(s, { ...snap("2026-12-09", 9), name: "JAMES" });
  const all = plain(C.loadFriends(s));
  assert.deepEqual(Object.keys(all), ["james"]);
  assert.equal(all.james.date, "2026-12-09");
  assert.deepEqual(all.james.movies, [{ t: "Iron Man", r: 9 }]);
  C.removeFriend(s, "James");
  assert.deepEqual(plain(C.loadFriends(s)), {});
});

test("stored snapshots are re-checked on load", () => {
  const s = memStore({ [C.FRIENDS_KEY]: JSON.stringify({
    a: { name: "<script>", movies: [{ t: "Iron Man", r: 8 }] },
    b: { name: "Bob", date: "x", movies: [{ t: "<b>", r: 8 }, { t: "Iron Man", r: 8 }] },
  }) });
  assert.deepEqual(plain(C.loadFriends(s)), { bob: { name: "Bob", date: null, movies: [{ t: "Iron Man", r: 8 }], shows: [] } });
  assert.deepEqual(plain(C.loadFriends(memStore({ [C.FRIENDS_KEY]: "not json" }))), {});
});

test("rows follow the first board's order, gaps and one-sided titles", () => {
  const a = [{ t: "A", r: 9 }, { t: "B", r: 8 }, { t: "C", r: 2 }];
  const b = [{ t: "C", r: 9 }, { t: "D", r: 7 }, { t: "A", r: 1 }];
  const rows = plain(C.compareRows(a, b));
  assert.deepEqual(rows.map((r) => r.t), ["A", "B", "C", "D"]);
  assert.deepEqual(rows.map((r) => r.gap), [1, null, -1, null]); // B and D don't count: only one side has them
  const s = plain(C.compareSummary(rows));
  assert.equal(s.shared, 2); assert.equal(s.avgGap, 1); assert.equal(s.far, 0);
  assert.equal(s.onlyA, 1); assert.equal(s.onlyB, 1);
});

test("a short list in the same order as a long one is no places apart", () => {
  const long = Array.from({ length: 40 }, (_, i) => ({ t: `T${i}`, r: 5 }));
  const s = plain(C.compareSummary(C.compareRows(long, long.filter((_, i) => i % 4 === 3))));
  assert.deepEqual([s.shared, s.match, s.avgGap, s.far, s.splits], [10, 100, 0, 0, []]);
});

test("render escapes text and has no editing or board writes", () => {
  assert.equal(C.esc(`<img src="x" onerror='y'>&`), "&#60;img src=&#34;x&#34; onerror=&#39;y&#39;&#62;&#38;");
  const render = section.match(/function renderCompare[\s\S]*$/)[0];
  for (const bad of ["setItem", "removeItem", "saveEdits", "pushGuesses", "EDITS_KEY", "GUESS_KEY", "applyPack",
    "makeDraggable", "data-drag", "contenteditable", "openHeadToHead", "openGuessPop", "offerUndo"])
    assert.ok(!render.includes(bad), `renderCompare must not use ${bad}`);
  // The only writes in the whole section go to the snapshot list.
  const writes = section.match(/store\.(setItem|removeItem)\([^,)]*/g);
  assert.deepEqual(writes, ["store.setItem(FRIENDS_KEY", "store.setItem(FRIENDS_KEY"]);
});

test("signing in as another name never changes Henry's board", () => {
  const s = memStore({ ...boards(), marvelRankedSharedClaimed: "Henry" });
  const before = new Map(s.m);
  C.claimSharedBoard(s, "James");
  C.claimSharedBoard(s, "Zed");
  for (const [k, v] of before) assert.equal(s.getItem(k), v);
  const fresh = memStore({ "marvelRankedEdits.v2:henry": "H", "marvelRankedEdits.v2": "shared" });
  C.claimSharedBoard(fresh, "James");
  assert.equal(fresh.getItem("marvelRankedEdits.v2:henry"), "H");
});

// Minimal DOM: each render rebuilds the form from innerHTML, like a browser does.
test("re-rendering keeps what was typed in the add form, and Add clears it", () => {
  const els = {};
  const el = (value = "") => ({ value, textContent: "", h: {}, addEventListener(t, f) { this.h[t] = f; }, querySelectorAll: () => [] });
  const unesc = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n));
  els["#view"] = { querySelectorAll: () => [], get innerHTML() { return this.html; }, set innerHTML(html) {
    this.html = html;
    for (const id of ["cmp-add", "cmp-msg"]) els[`#${id}`] = el();
    els["#cmp-paste"] = el(unesc(html.match(/id="cmp-paste"[^>]*>([^<]*)<\/textarea>/)[1]));
    els["#cmp-name"] = el(unesc(html.match(/id="cmp-name"[^>]*value="([^"]*)"/)[1]));
  } };
  const r = vm.createContext({ TextEncoder, TextDecoder, btoa, atob, $: (s) => els[s], store: memStore(),
    account: null, demoMode: false, movies: [], shows: [], ratingColor: () => ({}), location: {}, navigator: {}, nothingToLose: () => false });
  vm.runInContext(read("data.js"), r);
  vm.runInContext(`${helpers}${section}; Object.assign(globalThis, { renderCompare, compareState });`, r);
  const type = (id, v, ev = "input") => { els[id].value = v; els[id].h[ev]?.(); };
  const form = () => [els["#cmp-paste"].value, els["#cmp-name"].value];

  r.compareState.pending = { text: "add=old-link", name: "Old", shared: true };
  r.renderCompare();
  type("#cmp-paste", "my <edit>"); type("#cmp-name", "Zed");
  r.renderCompare(); // what switching a select or Movies/Shows does
  assert.deepEqual(form(), ["my <edit>", "Zed"]);

  type("#cmp-paste", C.shareCode("James", henry, "2026-12-09")); type("#cmp-name", "James");
  els["#cmp-add"].h.click();
  assert.deepEqual(form(), ["", ""]);
  r.renderCompare();
  assert.deepEqual(form(), ["", ""]);
});

test("each Remove button names the snapshot it removes (screen readers hear more than 'Remove')", () => {
  assert.match(app, /data-remove="\$\{esc\(f\.friend\)\}" aria-label="Remove \$\{esc\(f\.label\)\}"/);
});

test("a link becomes your own board only where no ranking is saved", () => {
  const src = app.slice(app.indexOf("const nothingToLose"), app.indexOf("function saveEdits()"));
  const run = (saved, movies, demoMode) => {
    const did = [];
    const r = vm.createContext({ store: memStore(saved), EDITS_KEY: "e", movies, shows: [], demoMode, showcase: true, snapshotState: () => ({ movies, shows: [], unwatched: ["x"], guesses: {} }),
      applyPack: (p) => did.push(["apply", p.movies.length]), saveEdits: () => did.push(["save"]), offerUndo: (u) => did.push(["undo", u.movies.length]) });
    return [vm.runInContext(`${src}; adoptBoard({ movies: [{ t: "Iron Man", r: 9 }], shows: [] })`, r), did];
  };
  assert.deepEqual(run({ e: "{}" }, ["Thor"], false), [false, []]);
  assert.deepEqual(run({}, ["Thor"], true), [true, [["apply", 1], ["save"], ["undo", 0]]]);
  assert.deepEqual(run({ e: "{}" }, [], false), [true, [["apply", 1], ["save"], ["undo", 0]]]);
  assert.deepEqual(run({}, ["Thor"], false), [true, [["apply", 1], ["save"], ["undo", 1]]]);
});

test("taste match: the share of title pairs both boards put in the same order", () => {
  const list = (s) => [...s].map((t) => ({ t, r: 5 }));
  const match = (a, b) => C.compareSummary(C.compareRows(list(a), list(b))).match;
  assert.equal(match("ABCDE", "ABCDE"), 100);
  assert.equal(match("ABCDE", "EDCBA"), 0);
  assert.equal(match("ABCDE", "BACDE"), 90, "one of ten pairs swapped");
  assert.equal(match("ABCDEX", "YABCDE"), 100, "titles only one ranked don't count");
  assert.equal(match("ABCD", "ABCD"), null, "too few shared titles");
});
