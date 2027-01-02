const $ = (sel) => document.querySelector(sel);

// Blocked storage (Safari's "Block All Cookies", some in-app browsers) throws
// on any localStorage access, which would stop this script before anything
// renders. Fall back to memory: edits then last for the visit only.
const memoryStore = () => {
  const m = new Map();
  return {
    memory: true, // saveStatus says edits won't survive a reload
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
};
const disk = (() => {
  try {
    localStorage.getItem("x");
    return localStorage;
  } catch { return memoryStore(); }
})();

const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const fmt = (n) => (Math.round(n * 100) / 100).toFixed(2).replace(/0$/, "").replace(/\.0$/, "");

// Everything starts unranked: the ranked lists begin empty and every title
// sits in an "unranked" pool in release order, waiting to be dragged in.
// The ratings in MOVIES/SHOWS are metadata, never applied here: a saved
// pack (this browser's, or Henry's HENRY pack in data.js) is the only thing
// that fills the ranked lists.
const MOVIE_META = new Map(MOVIES.map(({ rating, ...m }, i) => [m.title, { ...m, type: "movie", release: m.release ?? i + 1 }]));
const SHOW_META = new Map(SHOWS.map(({ rating, ...s }, i) => [s.title, { ...s, type: "show", release: s.release ?? i + 1 }]));
const UNWATCHED_META = new Map(UNWATCHED_SHOWS.map((u) => [u.title, { ...u, type: "show", release: u.release ?? null }]));
// Pre-Disney+ seasons are a watchlist, not a ranking: they stay out of both
// pools until they're added by hand from the Legacy TV tab. They are real
// show titles though, so a saved pack may carry them. LEGACY_SHOWS is in
// release order and every one of them predates WandaVision, hence the
// negative release numbers — added, they sit at the left of release-order
// views where they belong rather than at the end.
const LEGACY_META = new Map(LEGACY_SHOWS.map((s, i) =>
  [s.title, { ...s, type: "show", year: s.year ?? null, release: i - LEGACY_SHOWS.length }]));
// Released today or earlier but not yet in data.js: unranked, after every listed title.
{
  const listed = [...MOVIE_META.values(), ...SHOW_META.values(), ...UNWATCHED_META.values()];
  let next = Math.max(...listed.map((m) => m.release ?? 0)) + 1;
  for (const r of releasedSince(new Set(listed.map((m) => m.title)), new Date().toLocaleDateString("en-CA"))) {
    (r.type === "movie" ? MOVIE_META : UNWATCHED_META).set(r.title,
      { title: r.title, type: r.type, phase: r.phase ?? null, year: Number(r.date.slice(0, 4)), release: next++ });
  }
}
// UPCOMING minus anything that has joined the pools above.
const comingUp = UPCOMING.filter((t) => !MOVIE_META.has(t) && !UNWATCHED_META.has(t));
const ALL_SHOW_TITLES = new Set([...SHOW_META.keys(), ...UNWATCHED_META.keys(), ...LEGACY_META.keys()]);

const byRelease = (metas) => [...metas]
  .sort((a, b) => (a.release ?? Infinity) - (b.release ?? Infinity))
  .map((m) => m.title);

const movies = [];
let unrankedMovies = byRelease([...MOVIE_META.values()]);
const shows = [];
let unwatchedShows = byRelease([...SHOW_META.values(), ...UNWATCHED_META.values()]);

// "account" is just a name kept in this browser — no password and no
// server. Entering "Henry" with nothing saved under that name yet
// starts from Henry's rankings, which ship in data.js (HENRY); edits after
// that stay in this browser.
const USER_KEY = "marvelRankedUser";
let account = null;
try { account = disk.getItem(USER_KEY) || null; } catch {}
const VALID_USER = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,23}$/;
if (account && !VALID_USER.test(account)) account = null;
disk.removeItem("marvelRankedOwnerSecret"); // left over from the sheet sync's owner box
// Signed out, nothing saved in this browser is read or changed: every board, setting, friend's
// list and quiz score comes from an empty store that a reload clears.
const store = account ? disk : memoryStore();

// Edits live in this browser only (there is no server copy), one board per
// name: two names signed in on one browser must never share or overwrite a
// board. The plain keys hold what was ranked signed out until 2026-12-26 (see oldGuestBoard). The ".v2" keys date from the
// accounts era: v1 caches were written back when the site was single-user,
// so a device that visited before accounts existed would otherwise show
// those rankings to a signed-out visitor.
const boardKeys = (name) => {
  const s = name ? `:${name.trim().toLowerCase()}` : "";
  return [`marvelRankedEdits.v2${s}`, `marvelRankedGuesses.v2${s}`];
};

// Until 2026-12-09 every name in a browser shared the plain keys. The first
// name signed in after that keeps the shared board (a copy: the plain keys
// stay as they are); every later name starts empty.
const CLAIMED_KEY = "marvelRankedSharedClaimed";
function claimSharedBoard(store, name) {
  if (!name || store.getItem(CLAIMED_KEY) !== null) return;
  const own = boardKeys(name);
  if (!own.some((k) => store.getItem(k) !== null)) {
    try {
      boardKeys(null).forEach((k, i) => {
        const v = store.getItem(k);
        if (v !== null) store.setItem(own[i], v);
      });
    } catch (e) {
      own.forEach((k) => store.removeItem(k)); // a half copy would block the retry
      throw e;
    }
  }
  // Flag last: a copy that fails (storage full) leaves the claim for the next visit.
  store.setItem(CLAIMED_KEY, name);
}
try { claimSharedBoard(disk, account); } catch {} // full storage must not stop the app booting
const [EDITS_KEY, GUESS_KEY] = boardKeys(account);
disk.removeItem("marvelRankedEdits");
disk.removeItem("marvelRankedGuesses");

// Saving writes this tab's whole board, so a tab still showing an older copy
// (left open while another tab, or another sign-in, changed it) would quietly
// undo those edits on its next drag. Reload whenever storage stops matching
// what this tab last loaded or saved; suspended phone tabs miss "storage"
// events, so check again whenever the page comes back into view.
const boardSnapshot = () => [disk.getItem(USER_KEY), store.getItem(EDITS_KEY), store.getItem(GUESS_KEY)].join("\n");
let lastSeen = boardSnapshot();
function reloadIfStale() {
  if (boardSnapshot() !== lastSeen) location.reload();
}
addEventListener("storage", reloadIfStale);
addEventListener("pageshow", reloadIfStale);
document.addEventListener("visibilitychange", () => { if (!document.hidden) reloadIfStale(); });
// Asks the browser not to clear the board under storage pressure; a refusal changes nothing.
navigator.storage?.persist?.().catch(() => {});

// Every board write goes through here, all keys of one save in one call, so
// the header says "Saved" only if every write stuck. A board that changed
// since this tab last loaded or saved (another tab's write whose "storage"
// event hasn't run yet) reloads instead of being overwritten.
function persist(...entries) {
  if (boardSnapshot() !== lastSeen) return location.reload();
  try {
    entries.forEach(([key, value]) => store.setItem(key, value));
    saveStatus(disk.memory ? "blocked" : store.memory ? "guest" : "saved");
  } catch {
    saveStatus("failed"); // storage full or refused: the edit lives only until this tab closes
  }
  lastSeen = boardSnapshot(); // only this tab's writes since the check above
}

// Promoted legacy seasons ride in the guesses store: title -> rating, or
// null while the season is still in the pool. A pack's unwatched list
// can't say which legacy seasons were added by hand (packs from the old
// sheet sync listed them by row position), so the guesses store, saved and
// restored whole, carries that instead.
const LEGACY_STORE = "__legacy";
let legacyPromoted = {};

// A show dragged into the rankings keeps its metadata if it ever had any;
// otherwise phase/year stay null and phase- and year-based views skip it.
const promotedShow = (title) => {
  const meta = SHOW_META.get(title) ?? UNWATCHED_META.get(title) ?? LEGACY_META.get(title);
  return meta ? { ...meta } : { title, type: "show", phase: null, year: null, release: null };
};

// Ranked entries whose title this copy of the site doesn't know: a new release while the
// device's date or its offline copy is behind, or a renamed title. Never shown, but written
// back on every save, so they return once the title is known. at: place in the saved list.
const held = { movies: [], shows: [] };
const holdUnknown = (list, titles) => {
  const seen = new Set();
  return list.flatMap((e, at) => (typeof e?.t === "string" && okRating(e.r) && !titles.has(e.t) && !seen.has(e.t) && seen.add(e.t)
    ? [{ t: e.t, r: e.r, at }] : []));
};

// Apply a rankings pack ({movies, shows, unwatched} in best-to-worst order)
// from localStorage or HENRY in data.js. Ranked entries may be any unique
// subset of the known titles; everything left over returns to the unranked
// pools. A bad rating or repeat costs only that entry and an unknown title is
// held (above): this is the only copy of a board, and the next edit saves over it.
function applyPack(saved) {
  if (!saved) return;
  const known = (list, titles) => {
    const seen = new Set();
    return list.filter((e) => titles.has(e?.t) && okRating(e.r) && !seen.has(e.t) && seen.add(e.t));
  };

  if (Array.isArray(saved.movies)) {
    held.movies = holdUnknown(saved.movies, MOVIE_META);
    movies.length = 0;
    known(saved.movies, MOVIE_META).forEach((e, i) => movies.push({ ...MOVIE_META.get(e.t), rating: e.r, rank: i + 1 }));
    const ranked = new Set(movies.map((m) => m.title));
    unrankedMovies = byRelease([...MOVIE_META.values()].filter((m) => !ranked.has(m.title)));
  }

  // The saved unwatched list carries movie titles too (the web app keeps one
  // clear-these-ratings list); only real show titles count here.
  if (Array.isArray(saved.shows)) {
    // Packs from the old sheet sync may carry a promoted season without its
    // rating; fill it from the legacy store before judging the list, or it
    // would lose its place.
    const packedShows = known(saved.shows.map((e) =>
      e?.r == null && Number.isInteger(legacyPromoted[e?.t]) ? { ...e, r: legacyPromoted[e.t] } : e), ALL_SHOW_TITLES);
    const ranked = new Set(packedShows.map((e) => e.t));
    // The old sheet sync listed legacy rows as "unwatched" by position, so
    // the legacy store, not the pack, says which seasons were actually added.
    const packedUn = [...new Set(Array.isArray(saved.unwatched) ? saved.unwatched : [])]
      .filter((t) => ALL_SHOW_TITLES.has(t) && !ranked.has(t) && (!LEGACY_META.has(t) || t in legacyPromoted));
    held.shows = holdUnknown(saved.shows, ALL_SHOW_TITLES);
    shows.length = 0;
    packedShows.forEach((e, i) => shows.push({ ...promotedShow(e.t), rating: e.r, rank: i + 1 }));
    const seen = new Set([...ranked, ...packedUn]);
    // Same reason: a legacy season sitting in the pool is only in the store.
    const pooledLegacy = Object.keys(legacyPromoted)
      .filter((t) => legacyPromoted[t] == null && LEGACY_META.has(t) && !seen.has(t));
    unwatchedShows = [...pooledLegacy, ...packedUn,
      ...byRelease([...SHOW_META.values(), ...UNWATCHED_META.values()].filter((s) => !seen.has(s.title)))];
  }
}

// Expected ratings for the Coming Up slate, also browser-local. Titles with
// "Season" (plus known series) count as shows; everything else is a movie.
// Loaded before the cached edits: applyPack reads the legacy store to decide
// which legacy seasons belong in the pool.
let guesses = {};
// Guesses come from localStorage (or an old sheet-sync cache) and title
// guesses render as HTML, so keep only the shapes the site writes:
// a 0-10 integer per title, string lists for roster orders, and the legacy
// store (title -> 0-10 or null).
const okRating = (v) => Number.isInteger(v) && v >= 0 && v <= 10;
function cleanGuesses(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (k === LEGACY_STORE) {
      if (v && typeof v === "object" && !Array.isArray(v))
        out[k] = Object.fromEntries(Object.entries(v).filter(([, r]) => r === null || okRating(r)));
    } else if (Array.isArray(v)) out[k] = v.filter((t) => typeof t === "string");
    else if (okRating(v)) out[k] = v;
  }
  return out;
}
try { guesses = cleanGuesses(JSON.parse(store.getItem(GUESS_KEY))); } catch {}
legacyPromoted = guesses[LEGACY_STORE] ?? {};

(function loadEdits() {
  try { applyPack(JSON.parse(store.getItem(EDITS_KEY))); } catch {}
})();

if (account?.trim().toLowerCase() === "henry" && store.getItem(EDITS_KEY) === null) {
  // Guesses first: they carry the legacy store, which applyPack reads.
  if (store.getItem(GUESS_KEY) === null) {
    guesses = cleanGuesses(HENRY.guesses);
    legacyPromoted = guesses[LEGACY_STORE] ?? {};
  }
  applyPack(HENRY);
}

// Signed out, every tab with rankings asks for a name instead. "Try it without saving"
// opens an empty board that lives in this page only, never in the browser.
let trying = false;
const signedOut = () => !account && !trying;

// What was ranked signed out while that was still saved. It stays in the browser.
function oldGuestBoard() {
  const [edits, saved] = boardKeys(null).map((k) => { try { return JSON.parse(disk.getItem(k)); } catch { return null; } });
  return { ...cleanBoard(edits), guesses: knownGuesses(saved) };
}

const SIGN_IN = `<button class="cmpbtn primary" data-signin>Enter your name</button>`;
const MOVE_HINT = `To move them, tap "Copy my rankings" here and "Paste rankings" on the other device or browser.`;
function gatePanel() {
  // The first name to sign in gets the old signed-out board (claimSharedBoard).
  const waiting = disk.getItem(CLAIMED_KEY) === null && !boardIsEmpty(oldGuestBoard());
  return `<div class="panel gate">
    <h2>Your rankings go here</h2>
    ${disk.memory ? `<p>This browser blocks storage, so it can't save rankings.</p>` : `
    <p>${waiting ? "The rankings made here are still saved. Enter your name to get them back." : "Enter your name to save your Marvel rankings."}</p>
    <p>They're saved in this browser under your name, with no password. They don't show up on your other devices. ${MOVE_HINT}</p>
    ${SIGN_IN}`}
    <button class="cmpbtn" data-try>Try it without saving</button>
  </div>`;
}

function startTrying() {
  trying = true;
  const el = document.createElement("div");
  el.className = "try-banner";
  // Sits between nav and main, so name it as a landmark or screen readers skip it in landmark navigation.
  el.setAttribute("role", "region");
  el.setAttribute("aria-label", "Not saved");
  el.innerHTML = `<span><strong>Just trying it out.</strong> This board isn't saved: it's gone when you reload, leave or enter your name.</span>
    ${disk.memory ? "" : SIGN_IN}`;
  $("nav.tabs").after(el);
  $('nav.tabs button[data-view="rankings"]').click();
}

document.addEventListener("click", (e) => {
  if (e.target.closest("[data-signin]")) showSignin();
  else if (e.target.closest("[data-try]")) startTrying();
});

// Moving to a new phone or browser: a share link may become this browser's own
// board, but only while no ranking is saved here, so it can never replace one.
const nothingToLose = () => store.getItem(EDITS_KEY) === null || ![movies, shows, held.movies, held.shows].some((xs) => xs.length);

function adoptBoard(board) {
  if (!nothingToLose()) return false;
  replaceBoard(board);
  return true;
}

// Without guesses (a share link carries none) the ones here stay.
function replaceBoard(board) {
  const before = snapshotState();
  // Guesses first: they carry the legacy store, which applyPack reads.
  if (board.guesses) {
    guesses = board.guesses;
    legacyPromoted = guesses[LEGACY_STORE] ?? {};
  }
  applyPack({ movies: board.movies, shows: board.shows, unwatched: [] });
  saveEdits();
  offerUndo(before);
}

// The board as it is saved. Held entries go back to their place, or as near as their rating allows.
function savedPack() {
  const pack = (xs, unknown) => {
    const list = packOf(xs);
    for (const { t, r, at } of unknown) {
      const above = list.filter((e) => e.r > r).length, notBelow = list.filter((e) => e.r >= r).length;
      list.splice(Math.min(Math.max(at, above), notBelow), 0, { t, r });
    }
    return list;
  };
  return { movies: pack(movies, held.movies), shows: pack(shows, held.shows), unwatched: [...unwatchedShows, ...unrankedMovies] };
}

function saveEdits() {
  legacyPromoted = Object.fromEntries([
    ...shows.filter((s) => LEGACY_META.has(s.title)).map((s) => [s.title, s.rating]),
    ...unwatchedShows.filter((t) => LEGACY_META.has(t)).map((t) => [t, null]),
  ]);
  if (Object.keys(legacyPromoted).length) guesses[LEGACY_STORE] = legacyPromoted;
  else delete guesses[LEGACY_STORE];
  // The store lives in the guesses, so this save has to leave their local
  // copy in step — otherwise a promoted season's rating is only in the pack.
  persist(
    [GUESS_KEY, JSON.stringify(guesses)],
    [EDITS_KEY, JSON.stringify(savedPack())],
  );
}

// Guesses save on their own so a guess never writes a rankings pack (that
// would flag the browser as edited).
function pushGuesses() {
  persist([GUESS_KEY, JSON.stringify(guesses)]);
}

// One-level undo: every change snapshots the state it replaced and offers
// an Undo button for 5 seconds. Undoing restores the snapshot (rankings,
// pools, and guesses — which carry the roster orders too) and saves it
// like any other edit.
let undoState = null;
let undoTimer = null;
let undoThen = null; // what else to take back, for the popup that made the change

const undoBar = document.createElement("div");
undoBar.className = "undobar";
undoBar.innerHTML = `<button type="button">↩ Undo</button>`;
document.body.appendChild(undoBar);
undoBar.querySelector("button").addEventListener("click", () => performUndo());

function snapshotState() {
  return { ...savedPack(), guesses: JSON.parse(JSON.stringify(guesses)) };
}

function offerUndo(snapshot, then = null) {
  undoState = snapshot;
  undoThen = then;
  undoBar.classList.add("show");
  clearTimeout(undoTimer);
  undoTimer = setTimeout(dismissUndo, 5000);
}

function dismissUndo() {
  undoState = undoThen = null;
  undoBar.classList.remove("show");
}

function performUndo() {
  if (!undoState) return;
  // Save only what the undo actually rolled back: a guess-only undo must
  // not write a rankings pack (that would flag the browser as edited).
  const now = snapshotState();
  const packOf = (s) => JSON.stringify([s.movies, s.shows, s.unwatched]);
  const packChanged = packOf(now) !== packOf(undoState);
  const then = undoThen;
  restoreState(undoState);
  dismissUndo();
  if (packChanged) saveEdits();
  else pushGuesses();
  views[currentView]();
  then?.();
}

function restoreState(snap) {
  // Guesses first: they carry the legacy store, which applyPack reads to
  // decide which promoted seasons still belong in the pool.
  guesses = JSON.parse(JSON.stringify(snap.guesses)); // a copy: the snapshot may be restored again
  legacyPromoted = guesses[LEGACY_STORE] ?? {};
  applyPack(snap);
  // applyPack puts the movie pool in release order; give back the order it had.
  const pool = snap.unwatched.filter((t) => MOVIE_META.has(t));
  if (pool.length === unrankedMovies.length) unrankedMovies = pool;
}

const UPCOMING_SHOW_HINTS = [];
const isUpcomingShow = (t) => /season\b/i.test(t) || UPCOMING_SHOW_HINTS.includes(t);

// One distinct color per rating value, warm to cool: reds and yellows for
// the low end, bright green at 5, then a blue ladder — light blue 6,
// blue 7, indigo 8 — with purple at 9 and pink reserved for perfect 10s.
// Every tier boundary is a clear hue change rather than a subtle shade shift.
// Ink is chosen per step for contrast; every stop meets WCAG AA (4.5:1).
// A rainbow can't also run light-to-dark, so hue alone can't say "higher".
// The yellows were the brightest cells on the page at 3 and 4, shouting over
// the 9s and 10s; they're toned down so the top of the scale stays loudest.
const RATING_COLORS = [
  { bg: "#7f1d1d", ink: "#ffffff" }, // 0  dark red
  { bg: "#cf3535", ink: "#ffffff" }, // 1  red
  { bg: "#ef8146", ink: "#1a1a19" }, // 2  orange
  { bg: "#e8b84f", ink: "#1a1a19" }, // 3  yellow
  { bg: "#b8b04a", ink: "#1a1a19" }, // 4  yellow-green
  { bg: "#3cbb54", ink: "#1a1a19" }, // 5  bright green
  { bg: "#5aa7e6", ink: "#1a1a19" }, // 6  light blue
  { bg: "#2976d3", ink: "#ffffff" }, // 7  blue
  { bg: "#5b50e0", ink: "#ffffff" }, // 8  indigo
  { bg: "#8338ec", ink: "#ffffff" }, // 9  purple
  { bg: "#cc3a98", ink: "#ffffff" }, // 10 pink
];

// Fractional ratings (phase/franchise averages) blend between the two
// nearest stops instead of snapping to a whole-number color.
function mixHex(a, b, t) {
  const ch = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
  const lerp = (x, y) => Math.round(x + (y - x) * t).toString(16).padStart(2, "0");
  return `#${lerp(ch(a, 1), ch(b, 1))}${lerp(ch(a, 3), ch(b, 3))}${lerp(ch(a, 5), ch(b, 5))}`;
}

// WCAG contrast ratio of two #rrggbb colors.
function contrast(a, b) {
  const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

function ratingColor(rating) {
  const r = Math.max(0, Math.min(10, Number(rating)));
  const lo = Math.floor(r), hi = Math.ceil(r), t = r - lo;
  if (lo === hi) return RATING_COLORS[lo];
  // A blend can land mid-brightness where neither ink reaches 4.5:1 (e.g.
  // 6.6 between light blue and blue): dark ink only if it passes, else white
  // ink on a cell darkened just enough.
  let bg = mixHex(RATING_COLORS[lo].bg, RATING_COLORS[hi].bg, t);
  if (contrast(bg, "#1a1a19") >= 4.5 && contrast(bg, "#1a1a19") >= contrast(bg, "#ffffff")) return { bg, ink: "#1a1a19" };
  while (contrast(bg, "#ffffff") < 4.5) bg = mixHex(bg, "#000000", 0.03);
  return { bg, ink: "#ffffff" };
}

function meterRow({ rank, title, rating, tag }) {
  const c = ratingColor(rating);
  return `<div class="row" title="${title} — ${rating}/10">
    <span class="rank">${rank ?? "–"}</span>
    <span class="cellbox" style="background:${c.bg};color:${c.ink}">
      <span class="title">${title}${tag ? `<span class="phase-tag">${tag}</span>` : ""}</span>
      <span class="val">${rating}</span>
    </span>
  </div>`;
}

// Accent color per phase, used to separate the release-order gallery.
const PHASE_COLORS = {
  1: "#e05252", 2: "#ef9f43", 3: "#e7c94c",
  4: "#2fa9a0", 5: "#4a86e8", 6: "#a05ce8",
};

function coverMedia(title) {
  const src = coverThumb(COVERS[title], 120);
  return src
    ? `<img src="${src}" alt="" loading="lazy" class="${src.includes("logo") ? "contain" : ""}">`
    : `<span class="noimg">${title.replace(/[^A-Z]/g, "").slice(0, 2) || title[0]}</span>`;
}

function coverCard(item) {
  const rated = item.rating != null;
  const c = rated ? ratingColor(item.rating) : null;
  // Cards with their own action button stay plain divs (no nested buttons).
  return `<div class="card" data-detail="${item.title}"${item.action ? "" : ' role="button" tabindex="0"'} style="--phase:${PHASE_COLORS[item.phase] ?? "#8a8781"}"
      title="${item.title} — ${rated ? `${item.rating}/10` : "not ranked yet"}">
    ${coverMedia(item.title)}
    <span class="name">${item.title}</span>
    ${item.action ?? (rated
      ? `<span class="score" style="background:${c.bg};color:${c.ink}">${item.rating}</span>`
      : `<span class="score unknown">?</span>`)}
  </div>`;
}

function releaseGallery(items, heading) {
  // The shows array is rebuilt in rank order whenever edits are applied, so
  // release views must sort by release position themselves. Titles without a
  // release position (unwatched, promoted) sit at the end of their phase.
  items = items.filter((i) => i.phase != null)
    .sort((a, b) => (a.release ?? Infinity) - (b.release ?? Infinity));
  const phases = [...new Set(items.map((i) => i.phase))];
  return `<div class="panel">
    <h2>${heading} <span class="note">release order</span></h2>
    ${phases.map((p) => `
      <section class="phase-block">
        <h3 style="--phase:${PHASE_COLORS[p]}"><span class="dot"></span>Phase ${p}</h3>
        <div class="covers">${items.filter((i) => i.phase === p).map(coverCard).join("")}</div>
      </section>`).join("")}
  </div>`;
}

const byRank = (list) => [...list].sort((a, b) => a.rank - b.rank);

// The whole box drags (see makeDraggable); this marks its name as the button keyboards use.
const gripAttrs = (name) => `role="button" tabindex="0" aria-label="${name} move with the up and down arrow keys"`;

// The ranked lists are editable: every row (and every tier separator below
// 10) can be dragged. An item's rating is the tier header sitting above it,
// so dragging across a separator re-rates the item, and dragging a separator
// re-rates everything that changes side.
function rankRow(item) {
  const c = ratingColor(item.rating);
  return `<div class="row drag" data-drag data-title="${item.title}">
    <span class="rank">${item.rank}</span>
    <span class="cellbox" data-detail="${item.title}" style="background:${c.bg};color:${c.ink}">
      ${coverMedia(item.title)}
      <span class="title grip" ${gripAttrs(`${item.title}, number ${item.rank}, rated ${item.rating}. Enter to rate,`)}>${item.title}</span>
      <span class="val">${item.rating}</span>
    </span>
  </div>`;
}

// A title waiting to be ranked; a show also carries the rating expected of it.
function poolRow(title, guessable) {
  const g = guessable ? guesses[title] : null, c = g != null ? ratingColor(g) : null;
  return `<div class="row drag" data-drag data-title="${title}">
    <span class="rank">–</span>
    <span class="cellbox${c ? "" : " unwatched"}" data-detail="${title}"${c ? ` style="background:${c.bg};color:${c.ink}"` : ""}>
      ${coverMedia(title)}
      <span class="title grip" ${gripAttrs(`${title}, not ranked. Enter to rate,`)}>${title}</span>
      ${guessable ? `<button class="guess" data-title="${title}" title="what I expect to rate it">${g ?? "?"}</button>` : ""}
    </span>
  </div>`;
}

function tierRow(r) {
  const fixed = r === 10;
  return `<div class="tierrow${fixed ? " fixed" : ""}" ${fixed ? "" : "data-drag"} data-tier="${r}"
    style="--c:${RATING_COLORS[r].bg}">
    <span class="rank"></span>
    <span class="tierline${fixed ? "" : " grip"}" ${fixed ? "" : gripAttrs(`The ${r} line,`)}><b>${r}</b></span>
  </div>`;
}

function rankSeq(items) {
  let out = "";
  for (let r = 10; r >= 0; r--) {
    out += tierRow(r);
    out += byRank(items.filter((i) => i.rating === r)).map(rankRow).join("");
  }
  return out;
}

function avgChip(items) {
  if (!items.length) return "";
  return `<span class="avgchip" title="average rating">avg ${fmt(avg(items.map((i) => i.rating)))}</span>`;
}

// Re-derive ratings and ranks from the DOM order after a drop, then
// re-render. Whatever sits in the ranklist is ranked (with the tier's
// rating); whatever sits in the pool below doesn't count toward anything.
function commitMovies(rankEl, poolEl) {
  const snap = snapshotState();
  const rebuilt = [];
  let cur = 10, rank = 1;
  for (const el of rankEl.children) {
    if (el.dataset.tier !== undefined) cur = Number(el.dataset.tier);
    else if (el.dataset.title !== undefined) rebuilt.push({ ...MOVIE_META.get(el.dataset.title), rating: cur, rank: rank++ });
  }
  movies.length = 0;
  movies.push(...rebuilt);
  unrankedMovies = [...poolEl.children]
    .filter((el) => el.dataset.title !== undefined)
    .map((el) => el.dataset.title);
  saveEdits();
  offerUndo(snap);
  renderRankings();
}

// The shows panel commits from two lists: whatever sits in the ranklist is
// ranked (unwatched shows dropped there get promoted, with the tier's rating),
// and whatever sits in the unwatched list doesn't count toward anything.
function commitShows(rankEl, unwatchedEl) {
  const snap = snapshotState();
  const byTitle = new Map(shows.map((i) => [i.title, i]));
  const rebuilt = [];
  let cur = 10, rank = 1;
  for (const el of rankEl.children) {
    if (el.dataset.tier !== undefined) cur = Number(el.dataset.tier);
    else if (el.dataset.title !== undefined) {
      const it = byTitle.get(el.dataset.title) ?? promotedShow(el.dataset.title);
      it.rating = cur;
      it.rank = rank++;
      rebuilt.push(it);
    }
  }
  shows.length = 0;
  shows.push(...rebuilt);
  unwatchedShows = [...unwatchedEl.children]
    .filter((el) => el.dataset.title !== undefined)
    .map((el) => el.dataset.title);
  saveEdits();
  offerUndo(snap);
  renderRankings();
}

// One arrow-key step: past the neighbour, or into the next list at the end of the
// ranked one. Pools keep their own order, so up from a pool goes straight to the
// ranked list. A tier line never crosses another (that would re-rate a whole tier).
function moveRow(row, lists, down) {
  const at = lists.indexOf(row.parentElement);
  const next = down ? row.nextElementSibling : row.previousElementSibling;
  if (at === 0 && next) {
    if (next.classList.contains("fixed") || (row.dataset.tier !== undefined && next.dataset.tier !== undefined)) return false;
    if (down) next.after(row); else next.before(row);
    return true;
  }
  const other = row.dataset.tier === undefined ? lists[at + (down ? 1 : -1)] : null;
  if (!other) return false;
  if (down) other.prepend(row); else other.append(row);
  return true;
}

// Pixels to scroll after `ms` with a dragged row held near the top or bottom of the
// screen: faster the closer to the edge, 0 away from it. By time, not by frame, so a
// slow phone scrolls as fast as a quick one.
const DRAG_EDGE = 80;
function dragScrollStep(y, height, ms) {
  const into = y < DRAG_EDGE ? y - DRAG_EDGE : y > height - DRAG_EDGE ? y - height + DRAG_EDGE : 0;
  return Math.max(-1, Math.min(1, into / DRAG_EDGE)) * Math.min(ms, 100);
}

// Rows drag freely across the given containers (ranked list and, for shows,
// the unwatched list). Tier separators stay confined to the first container.
// The whole row is the handle: a mouse drags once it has moved a little, a finger
// after holding still, so a swipe scrolls the page and a tap or click stays a tap.
const HOLD_MS = 250;
function makeDraggable(containers, onCommit) {
  containers = containers.filter(Boolean);
  let busy = false, lifted = false; // a press is being watched; its row is moving
  for (const container of containers) {
    // Holds the page still under a lifted row. It has to be listening before the touch starts:
    // touch-action can't change halfway through one.
    container.addEventListener("touchmove", (e) => { if (lifted) e.preventDefault(); }, { passive: false });
    // A long press would open Android's menu and end the drag.
    container.addEventListener("contextmenu", (e) => { if (busy) e.preventDefault(); });
    container.addEventListener("keydown", (e) => {
      if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || container.closest(".finding")) return;
      const row = e.target.closest(".grip")?.closest("[data-drag]");
      if (!row) return;
      e.preventDefault(); // no page scroll
      if (!moveRow(row, containers, e.key === "ArrowDown")) return;
      const { title, tier } = row.dataset;
      // Movies and shows each have a "9" line, so remember which one this is.
      const twins = () => [...$("#view").querySelectorAll("[data-drag]")]
        .filter((r) => r.dataset.title === title && r.dataset.tier === tier);
      const nth = twins().indexOf(row);
      onCommit(); // redraws the lists, so find the row again
      twins()[nth]?.querySelector(".grip").focus();
    });
    container.addEventListener("pointerdown", (e) => {
      const row = e.target.closest("[data-drag]");
      // Searching hides rows, so there is no telling where a drop would land.
      if (busy || !row || e.button || !e.isPrimary || e.target.closest("button") || container.closest(".finding")) return;
      const mouse = e.pointerType === "mouse";
      const home = row.parentElement, after = row.nextElementSibling;
      const isTier = row.dataset.tier !== undefined;
      busy = true;
      const lift = () => {
        clearTimeout(hold);
        lifted = true;
        row.classList.add("dragging");
        if (!mouse) navigator.vibrate?.(12);
      };
      const hold = mouse ? 0 : setTimeout(lift, HOLD_MS);
      // Held at a screen edge, the page scrolls under the row: on a phone the pool is
      // several screens below the top of the rankings. Not before the finger has really
      // moved, so a press at the edge doesn't scroll by itself.
      let at = e, frame = 0, last = 0;
      const edgeScroll = (now) => {
        const y = scrollY;
        scrollBy(0, dragScrollStep(at.clientY, innerHeight, Math.max(0, now - last)));
        last = now;
        if (scrollY !== y) place(at);
        frame = requestAnimationFrame(edgeScroll);
      };
      const onMove = (ev) => {
        if (ev.pointerId !== e.pointerId) return; // a second finger isn't this drag
        if (mouse && !ev.buttons) return finish(ev); // the button came up where we couldn't see it
        if (!lifted) {
          if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < (mouse ? 5 : 10)) return;
          if (!mouse) return finish(ev); // moved before the hold: a scroll
          lift();
        }
        at = ev;
        place(ev);
        if (!frame && Math.abs(ev.clientY - e.clientY) > 8) {
          last = performance.now();
          frame = requestAnimationFrame(edgeScroll);
        }
      };
      const place = (ev) => {
        // Pick the container under the pointer, then insert before the first
        // non-dragged row whose midpoint is below it. The fixed 10-header is
        // excluded, so nothing lands above it.
        const zones = isTier ? [containers[0]] : containers;
        let target = zones.find((z) => {
          const r = z.getBoundingClientRect();
          return ev.clientY >= r.top - 10 && ev.clientY <= r.bottom + 10;
        });
        if (!target) {
          target = zones.reduce((best, z) => {
            const r = z.getBoundingClientRect();
            const d = Math.min(Math.abs(ev.clientY - r.top), Math.abs(ev.clientY - r.bottom));
            return !best || d < best.d ? { z, d } : best;
          }, null).z;
        }
        const candidates = [...target.children]
          .filter((c) => c !== row && !c.classList.contains("fixed"))
          .map((c) => ({ c, b: c.getBoundingClientRect() }));
        // A list laid out in columns needs the pointer read in reading order:
        // a row further down always comes later, and within the same band the
        // one to the right does. Single-column lists have no second column to
        // confuse, so they keep the plain midpoint test.
        const columns = candidates.some(({ b }, i) => i && Math.abs(b.top - candidates[i - 1].b.top) < 2);
        const next = (candidates.find(({ b }) => columns
          ? b.top + b.height / 2 - ev.clientY > b.height / 2 ||
            (Math.abs(b.top + b.height / 2 - ev.clientY) <= b.height / 2 && b.left + b.width / 2 > ev.clientX)
          : ev.clientY < b.top + b.height / 2)?.c) ?? null;
        if (row.parentElement !== target || next !== row.nextElementSibling) target.insertBefore(row, next);
      };
      const finish = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        cancelAnimationFrame(frame);
        clearTimeout(hold);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        const dragged = lifted;
        busy = lifted = false;
        if (!dragged) return;
        row.classList.remove("dragging");
        // Letting go isn't a click on the row.
        const noClick = (c) => { c.stopPropagation(); c.preventDefault(); };
        window.addEventListener("click", noClick, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", noClick, true), 50);
        // Put back where it was: nothing to save. A tap
        // used to save the example board as the visitor's own.
        if (container.isConnected && row.parentElement === home && row.nextElementSibling === after) return;
        // If a re-render replaced the list mid-drag, the drop would commit
        // from a detached DOM — discard it.
        if (ev.type === "pointerup" && container.isConnected) onCommit();
        else views[currentView]();
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    });
  }
}

// An upcoming title with a pick-your-own expected rating. The score cell is a
// button ("?" until a guess is made) that opens a color-coded picker.
function guessRow(title) {
  const g = guesses[title];
  const c = g != null ? ratingColor(g) : null;
  return `<div class="row">
    <span class="rank">–</span>
    <span class="cellbox${c ? "" : " unwatched"}"${c ? ` style="background:${c.bg};color:${c.ink}"` : ""}>
      <span class="title">${title}</span>
      <button class="guess" data-title="${title}" title="what I expect to rate it">${g ?? "?"}</button>
    </span>
  </div>`;
}

// One shared picker popup, styled like the site: a grid of rating chips in
// their scale colors, plus "?" to clear the guess.
let guessPop = null;
function closeGuessPop() { guessPop?.remove(); guessPop = null; }

// A redraw replaces the button that was used; its replacement takes the keyboard focus.
const refocus = (sel, title) => [...document.querySelectorAll(sel)]
  .find((b) => Object.values(b.dataset).includes(title))?.focus({ preventScroll: true });

function openGuessPop(btn) {
  closeGuessPop();
  const title = btn.dataset.title;
  const cur = guesses[title];
  guessPop = document.createElement("div");
  guessPop.className = "guess-pop";
  guessPop.innerHTML = Array.from({ length: 11 }, (_, i) => 10 - i).map((r) => {
    const c = RATING_COLORS[r];
    return `<button class="opt${cur === r ? " sel" : ""}" data-r="${r}"
      style="background:${c.bg};color:${c.ink}">${r}</button>`;
  }).join("") + `<button class="opt clear${cur == null ? " sel" : ""}" aria-label="Clear guess">?</button>`;
  guessPop.addEventListener("click", (e) => {
    const opt = e.target.closest(".opt");
    if (!opt) return;
    const snap = snapshotState();
    if ("r" in opt.dataset) guesses[title] = Number(opt.dataset.r);
    else delete guesses[title];
    pushGuesses();
    offerUndo(snap);
    closeGuessPop();
    const find = $("#find")?.value ?? "";
    renderRankings();
    if (find.trim()) { // still guessing down the list that was searched for
      $("#find").value = find;
      findTitles(find);
    }
    refocus("button.guess", title);
  });
  guessPop.dataset.title = title;
  document.body.appendChild(guessPop);
  const b = btn.getBoundingClientRect();
  const x = Math.max(8, Math.min(b.right - guessPop.offsetWidth, window.innerWidth - guessPop.offsetWidth - 8));
  let y = b.bottom + 6;
  if (y + guessPop.offsetHeight > window.innerHeight - 8) y = b.top - guessPop.offsetHeight - 6;
  guessPop.style.left = `${x}px`;
  guessPop.style.top = `${y}px`;
  guessPop.querySelector(".sel").focus({ preventScroll: true });
}

document.addEventListener("pointerdown", (e) => {
  if (guessPop && !guessPop.contains(e.target) && !e.target.closest("button.guess")) closeGuessPop();
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !guessPop) return;
  const { title } = guessPop.dataset;
  closeGuessPop();
  refocus("button.guess", title);
});
// Cmd/Ctrl+Z while the Undo button is up; a text field keeps its own undo.
document.addEventListener("keydown", (e) => {
  if (e.key !== "z" || !(e.metaKey || e.ctrlKey) || e.shiftKey || !undoState || e.target.matches?.("input, textarea")) return;
  e.preventDefault();
  performUndo();
});

function comingUpPanel(titles, kind) {
  return `<div class="panel"><h2>Coming up <span class="note">${titles.length} ${titles.length === 1 ? kind.slice(0, -1) : kind} · pick an expected rating</span></h2>
    ${titles.map(guessRow).join("")}
    <button type="button" class="uplink" data-goto="upcoming">Release dates →</button>
  </div>`;
}

// Upcoming tab: every announced movie and show with its date, soonest first.
// Dates come from releases.js (hand-kept, official only); nothing here is ranked.
function renderUpcoming() {
  const today = new Date().toLocaleDateString("en-CA");
  const list = upcomingReleases(UPCOMING, today, isUpcomingShow);
  $("#view").innerHTML = `
    <div class="panel upwrap">
      <h2>Upcoming <span class="note">${list.length} movies and shows, soonest first</span></h2>
      <ol class="uplist">${list.map((r) => {
        const count = releaseCountdown(r.date, today);
        return `<li class="uprow">
          <span class="uptitle">${r.title}</span>
          <span class="uptype ${r.type}">${r.type === "show" ? "Show" : "Movie"}</span>
          <span class="update${r.date ? "" : " tba"}">${releaseLabel(r.date)}</span>
          <span class="upcount">${count ?? (r.date ? "" : "No date yet")}${count && r.date > today
            ? `<a class="upcal" href="data:text/calendar;charset=utf-8,${encodeURIComponent(releaseIcs(r))}" download="${r.title.replace(/\W+/g, "-").toLowerCase()}.ics" aria-label="Add ${r.title} to your calendar">+ Calendar</a>` : ""}</span>
        </li>`;
      }).join("")}</ol>
      <p class="fineprint">Official Marvel and Disney dates only, checked ${releaseLabel(RELEASES_CHECKED)}.
        A year or month means only that window is announced. Movies are US theatrical dates, shows are Disney+ premieres.</p>
    </div>`;
}

document.addEventListener("click", (e) => {
  const go = e.target.closest("[data-goto]");
  if (go) document.querySelector(`nav.tabs button[data-view="${go.dataset.goto}"]`)?.click();
});

function renderRankings() {
  closeGuessPop();
  const edited = account && store.getItem(EDITS_KEY) !== null;
  const prefs = loadViewPrefs();
  const how = matchMedia("(pointer: coarse)").matches ? "hold and drag to move, tap to rate" : "drag to move, click to rate";
  const upMovies = comingUp.filter((t) => !isUpcomingShow(t));
  const upShows = comingUp.filter(isUpcomingShow);
  $("#view").innerHTML = `
    <div class="split ${viewClasses(prefs)}">
      <div class="release-pane">
        ${releaseGallery([...movies, ...unrankedMovies.map((t) => MOVIE_META.get(t)).filter(Boolean)], "Movies")}
        <div class="section-gap"></div>
        ${releaseGallery([...shows, ...unwatchedShows.map(promotedShow)], "Shows")}
      </div>
      <div class="rank-pane">
        <div class="boardbar">
          <button class="cmpbtn" id="quick-rank">Quick rank</button>
          ${boardIsEmpty(ownBoard()) ? "" : `<button class="cmpbtn" id="board-copy">Copy my rankings</button>`}
          <button class="cmpbtn" id="board-paste">Paste rankings</button>
          ${movies.length + shows.length ? `<button class="cmpbtn" id="board-clear">Clear rankings</button>` : ""}
          <span class="fineprint" id="board-msg" role="status"></span>
        </div>
        <div class="boardbar findbar">
          <input type="search" id="find" placeholder="Find a title" aria-label="Find a title" autocomplete="off" spellcheck="false">
          <button class="cmpbtn" id="view-btn" aria-expanded="false" aria-controls="view-opts">View</button>
          <span class="fineprint" id="find-msg" role="status"></span>
        </div>
        <div class="viewopts" id="view-opts" hidden>${viewOptions(prefs)}</div>
        <div class="grid-2">
          <div class="stack">
            <div class="panel"><h2>Movies ${avgChip(movies)}${movies.length ? `<button class="avgchip cardbtn" data-card="movies" title="make a shareable top-10 image">top 10 card</button><button class="avgchip cardbtn" data-card="movies-all" title="make a shareable image of the whole ranked list">full list card</button>` : ""}<span class="note">${movies.length} ranked · ${how}</span></h2>
              <div class="ranklist" data-kind="movies">${rankSeq(movies)}</div>
              <h2 class="subheading">Unranked <span class="note">${unrankedMovies.length} movie${unrankedMovies.length === 1 ? "" : "s"} · drag up to rank</span></h2>
              <div class="unwatchedlist" data-kind="movie-pool">${unrankedMovies.map((t) => poolRow(t)).join("")}</div>
            </div>
            ${comingUpPanel(upMovies, "movies")}
          </div>
          <div class="stack">
            <div class="panel"><h2>Shows ${avgChip(shows)}${shows.length ? `<button class="avgchip cardbtn" data-card="shows" title="make a shareable top-10 image">top 10 card</button><button class="avgchip cardbtn" data-card="shows-all" title="make a shareable image of the whole ranked list">full list card</button>` : ""}<span class="note">${shows.length} ranked · ${how}</span></h2>
              <div class="ranklist" data-kind="shows">${rankSeq(shows)}</div>
              <h2 class="subheading">Haven't seen <span class="note">${unwatchedShows.length} show${unwatchedShows.length === 1 ? "" : "s"} · guesses don't count · drag up to rank</span></h2>
              <div class="unwatchedlist" data-kind="show-pool">${unwatchedShows.map((t) => poolRow(t, true)).join("")}</div>
            </div>
            ${comingUpPanel(upShows, "shows")}
          </div>
        </div>
        ${edited ? `<p class="fineprint">Rankings are saved in this browser only, under ${account}, with no password. ${MOVE_HINT}</p>` : ""}
      </div>
    </div>`;
  const movieList = $("#view").querySelector('.ranklist[data-kind="movies"]');
  const moviePool = $("#view").querySelector('.unwatchedlist[data-kind="movie-pool"]');
  makeDraggable([movieList, moviePool], () => commitMovies(movieList, moviePool));
  const showList = $("#view").querySelector('.ranklist[data-kind="shows"]');
  const unwatchedList = $("#view").querySelector('.unwatchedlist[data-kind="show-pool"]');
  makeDraggable([showList, unwatchedList], () => commitShows(showList, unwatchedList));
  $("#view").querySelectorAll("button.guess").forEach((btn) =>
    btn.addEventListener("click", () => openGuessPop(btn)));
  const cards = {
    movies: () => openTopCard("movies"),
    shows: () => openTopCard("shows"),
    "movies-all": () => openShareCard(movies, `ALL ${movies.length} MOVIES, RANKED`, "marvel-ranked-all-movies.png", 10, true),
    "shows-all": () => openShareCard(shows, `ALL ${shows.length} SHOWS, RANKED`, "marvel-ranked-all-shows.png", 10, true),
  };
  $("#view").querySelectorAll("button.cardbtn").forEach((btn) =>
    btn.addEventListener("click", () => cards[btn.dataset.card]?.()));
  $("#quick-rank").addEventListener("click", openQuickRank);
  $("#board-copy")?.addEventListener("click", copyBoard);
  $("#board-paste").addEventListener("click", () => openPasteBoard());
  $("#board-clear")?.addEventListener("click", openClearBoard);
  $("#find").addEventListener("input", (e) => findTitles(e.target.value));
  $("#view-btn").addEventListener("click", (e) => {
    const opts = $("#view-opts");
    opts.hidden = !opts.hidden;
    e.currentTarget.setAttribute("aria-expanded", !opts.hidden);
  });
  $("#view-opts").addEventListener("change", (e) => changeView(e.target));
}

// How the Rankings tab looks, one setting per name in this browser, like the boards. Everything
// is in the page and CSS hides it, so a change needs no redraw and hidden covers never download.
const VIEW_KEY = `marvelRankedView.v1${account ? `:${account.trim().toLowerCase()}` : ""}`;
function cleanViewPrefs(raw) {
  const p = raw && typeof raw === "object" ? raw : {};
  const phases = p.phases !== false;
  return {
    phases, coming: p.coming !== false,
    covers: typeof p.covers === "boolean" ? p.covers : !phases, // the phase lists leave room for covers
    lists: ["movies", "shows"].includes(p.lists) ? p.lists : "both",
  };
}
function loadViewPrefs() {
  try { return cleanViewPrefs(JSON.parse(store.getItem(VIEW_KEY))); } catch { return cleanViewPrefs(); }
}
const viewClasses = (p) => [!p.phases && "no-phases", !p.coming && "no-coming", p.covers && "with-covers",
  p.lists !== "both" && `only-${p.lists}`].filter(Boolean).join(" ");

function viewOptions(p) {
  const box = (name, label) => `<label><input type="checkbox" name="${name}"${p[name] ? " checked" : ""}> ${label}</label>`;
  return `${box("phases", "Lists by phase")}${box("covers", "Covers in the rankings")}${box("coming", "Coming up")}
    <label>Show <select name="lists">${[["both", "Movies and shows"], ["movies", "Movies only"], ["shows", "Shows only"]]
      .map(([v, l]) => `<option value="${v}"${p.lists === v ? " selected" : ""}>${l}</option>`).join("")}</select></label>`;
}

function changeView({ name, type, checked, value }) {
  let saved = {};
  try { saved = JSON.parse(store.getItem(VIEW_KEY)) ?? {}; } catch {}
  saved[name] = type === "checkbox" ? checked : value;
  try { store.setItem(VIEW_KEY, JSON.stringify(saved)); } catch { saveStatus("failed"); }
  const now = cleanViewPrefs(saved);
  $(".split").className = `split ${viewClasses(now)}`;
  $("#view-opts [name=covers]").checked = now.covers; // follows the phase lists until set by hand
}

// "spiderman", "x men" and "deadpool and wolverine" find their titles: punctuation doesn't
// count, and each word may stand anywhere in the title.
const findWords = (s) => s.toLowerCase().normalize("NFD").replace(/&/g, " and ").replace(/[^a-z0-9\s]/g, "").split(/\s+/).filter(Boolean);
const titleMatches = (title, text) => {
  const hay = findWords(title).join(" ");
  return findWords(text).every((w) => hay.includes(w));
};

// Hides every ranking row whose title doesn't match; an empty search shows them all again.
function findTitles(text) {
  const q = text.trim();
  const rows = [...document.querySelectorAll(".rank-pane .row")];
  $(".rank-pane").classList.toggle("finding", !!q);
  for (const row of rows) row.hidden = !titleMatches(row.querySelector(".title").textContent, q);
  const n = rows.filter((row) => row.offsetParent).length; // counts only the lists on screen
  $("#find-msg").textContent = q ? `${n || "No"} title${n === 1 ? "" : "s"} found` : "";
}

// Where a title lands from its popup: the end of a rating's tier, a rank (it takes the rating of
// the title now there) or, with neither, out of the ranking.
function placeIn(list, item, { rating, rank }) {
  const now = byRank(list), rest = now.filter((i) => i.title !== item.title);
  if (rank) rating = (now[rank - 1] ?? now.at(-1)).rating;
  const at = rank ? rank - 1 : rest.filter((i) => i.rating >= rating).length;
  if (rating != null) rest.splice(at, 0, { ...item, rating });
  return rest.map((i, k) => ({ ...i, rank: k + 1 }));
}

function moveTitle(title, to) {
  const isMovie = MOVIE_META.has(title), list = isMovie ? movies : shows;
  const placed = placeIn(list, isMovie ? MOVIE_META.get(title) : promotedShow(title), to);
  list.splice(0, list.length, ...placed);
  const pool = (isMovie ? unrankedMovies : unwatchedShows).filter((t) => t !== title);
  if (!placed.some((i) => i.title === title)) pool.unshift(title);
  if (isMovie) unrankedMovies = pool; else unwatchedShows = pool;
}

function placeTitle(title, to) {
  const snap = snapshotState();
  moveTitle(title, to);
  saveEdits();
  offerUndo(snap);
  views[currentView]();
  // Show where it went.
  const row = [...document.querySelectorAll(".rank-pane [data-title]")].find((r) => r.dataset.title === title);
  row?.scrollIntoView({ block: "center" });
  row?.querySelector(".grip").focus({ preventScroll: true });
  row?.classList.add("landed");
}

// Share card: the top 10 movies drawn onto a canvas — poster, title, rating
// chip per row under the red site plate — for downloading or sharing.
// Wikimedia serves CORS headers, so covers load with crossOrigin and the
// canvas stays exportable; a failed cover falls back to an initials box.
function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Posters for titles, portraits for characters — both draw onto share cards.
const artFor = (title) => COVERS[title] ?? CHARACTER_ART[title];

const loadCover = (title, attempt = 0) => new Promise((resolve) => {
  const src = artFor(title);
  if (!src) return resolve(null);
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.referrerPolicy = "no-referrer";
  img.onload = () => resolve(img);
  // Wikipedia sometimes 429s a burst of cover requests; one spaced retry
  // (cache-busted so the browser refetches) usually clears it.
  img.onerror = () => attempt < 1
    ? setTimeout(() => loadCover(title, attempt + 1).then(resolve), 1500)
    : resolve(null);
  if (!attempt) setTimeout(resolve, 8000, null); // a cover that hangs on a weak signal must not hold up the card
  img.src = src + (attempt ? (src.includes("?") ? "&" : "?") + "retry=" + attempt : "");
});

const cardFont = (size, weight = 700) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;

// Load a few covers at a time instead of all at once — a full burst trips
// Wikipedia's rate limiting and random cards come back blank.
async function loadCovers(items) {
  const imgs = [];
  const queue = items.map((m, i) => [i, m.title]);
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (queue.length) {
      const [i, title] = queue.shift();
      imgs[i] = await loadCover(title);
    }
  }));
  return imgs;
}

// Red plate header, same as the site's hero.
function drawCardHeader(ctx, W, subtitle) {
  ctx.font = cardFont(88, 900);
  const plateW = ctx.measureText("MARVEL RANKED").width + 100;
  ctx.fillStyle = "#e62429";
  ctx.fillRect((W - plateW) / 2, 70, plateW, 130);
  ctx.fillStyle = "#ffffff";
  ctx.fillText("MARVEL RANKED", W / 2, 141);
  ctx.font = cardFont(34, 600);
  ctx.fillStyle = "#898781";
  ctx.fillText(subtitle, W / 2, 300);
}

// A poster clipped to a rounded cell. Landscape logo images get letterboxed
// instead of being cropped to a sliver; a missing cover falls back to an
// initials box.
function drawPoster(ctx, img, title, x, y, w, h, radius) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.clip();
  if (img) {
    const wide = img.width / img.height >= 1;
    const s = wide
      ? Math.min((w - 24) / img.width, (h - 24) / img.height)
      : Math.max(w / img.width, h / img.height);
    if (wide) { ctx.fillStyle = "#1c1c24"; ctx.fillRect(x, y, w, h); }
    ctx.drawImage(img, x + (w - img.width * s) / 2, y + (h - img.height * s) / 2, img.width * s, img.height * s);
  } else {
    ctx.fillStyle = "#1c1c24";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#6b6b78";
    ctx.font = cardFont(Math.round(w * 0.23), 700);
    ctx.fillText(title.replace(/[^A-Z]/g, "").slice(0, 2) || title[0], x + w / 2, y + h / 2);
  }
  ctx.restore();
}

// Rank badge: red circle in the poster's top-left corner.
function drawRankBadge(ctx, rank, bx, by, r) {
  ctx.beginPath();
  ctx.arc(bx, by, r, 0, Math.PI * 2);
  ctx.fillStyle = "#e62429";
  ctx.fill();
  ctx.lineWidth = Math.max(3, Math.round(r / 9));
  ctx.strokeStyle = "#0d0d0d";
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = cardFont(Math.round(r * 1.1), 900);
  ctx.fillText(String(rank), bx, by + r * 0.06);
}

async function buildShareCard(items, subtitle, limit = 10) {
  const top = byRank(items).slice(0, limit);
  const imgs = await loadCovers(top);
  const W = 1080, H = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#0d0d0d";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  drawCardHeader(ctx, W, subtitle);

  // Covers only, podium layout: #1 big in the middle flanked by #2 and #3,
  // then the rest split over two centered grid rows (4/3 for a top 10,
  // 4/4 for a top 11). Rank badges carry the ordering.
  const cells = [
    { rank: 2, x: 25, y: 495, w: 310, h: 465 },
    { rank: 1, x: 360, y: 420, w: 360, h: 540 },
    { rank: 3, x: 745, y: 495, w: 310, h: 465 },
  ];
  const rest = top.length - 3;
  const rowA = Math.min(Math.ceil(rest / 2), 4);
  [[rowA, 1010], [rest - rowA, 1420]].forEach(([n, y], row) => {
    const gw = n * 240 + (n - 1) * 24;
    const x0 = (W - gw) / 2;
    for (let i = 0; i < n; i++) {
      cells.push({ rank: 4 + row * rowA + i, x: x0 + i * 264, y, w: 240, h: 360 });
    }
  });
  for (const cell of cells) {
    const m = top[cell.rank - 1];
    if (!m) continue;
    const { x, y, w, h } = cell;
    drawPoster(ctx, imgs[cell.rank - 1], m.title, x, y, w, h, cell.rank === 1 ? 18 : 14);
    const big = cell.rank === 1;
    const r = big ? 52 : 42;
    drawRankBadge(ctx, cell.rank, x + r + 10, y + r + 10, r);
  }
  return canvas;
}

// The whole ranked list on one tall card: a grid of covers (5 wide, fewer
// for a short list) in rank order, each with a rank badge and a rating chip in the list's colors.
async function buildFullCard(items, subtitle) {
  const list = byRank(items);
  const imgs = await loadCovers(list);
  const cols = list.length <= 4 ? list.length : list.length <= 8 ? 4 : 5;
  const W = 1080, margin = 36, gap = 18;
  const cw = (W - margin * 2 - gap * (cols - 1)) / cols;
  const ch = cw * 1.5;
  const rows = Math.ceil(list.length / cols);
  const top = 360;
  const H = top + rows * (ch + gap) - gap + 50;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#0d0d0d";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  drawCardHeader(ctx, W, subtitle);

  list.forEach((m, i) => {
    const x = margin + (i % cols) * (cw + gap);
    const y = top + Math.floor(i / cols) * (ch + gap);
    drawPoster(ctx, imgs[i], m.title, x, y, cw, ch, 12);
    drawRankBadge(ctx, i + 1, x + 34, y + 34, 26);
    // Rating chip, bottom-right, in the same color scale as the site.
    const c = ratingColor(m.rating);
    const pw = 52, ph = 40;
    roundRectPath(ctx, x + cw - pw - 8, y + ch - ph - 8, pw, ph, 9);
    ctx.fillStyle = c.bg;
    ctx.fill();
    ctx.fillStyle = c.ink;
    ctx.font = cardFont(26, 800);
    ctx.fillText(String(m.rating), x + cw - pw / 2 - 8, y + ch - ph / 2 - 7);
  });
  return canvas;
}

// A popup belongs to the tab it opened on, so Back / Forward to another tab closes it. On
// Android, Back closes just the popup and the tab stays (Chrome's CloseWatcher).
// shortcut: Safari has no CloseWatcher, so an iPhone's back swipe closes the popup and leaves the tab too.
// Until it closes, keys and screen readers can't reach what is behind it: Space pressed
// the covered button again and opened a second card. Call destroy() before giving the focus back.
function onBackPress(close, modal) {
  const behind = [...document.querySelectorAll(".wrap, .share-modal")].filter((e) => e !== modal && !e.inert);
  behind.forEach((e) => { e.inert = true; });
  window.addEventListener("hashchange", close);
  const watcher = typeof CloseWatcher === "undefined" ? null : new CloseWatcher();
  if (watcher) watcher.onclose = close;
  return { destroy() { behind.forEach((e) => { e.inert = false; }); window.removeEventListener("hashchange", close); watcher?.destroy(); } };
}

// Popups announce themselves as modal dialogs to screen readers.
function asDialog(modal, label) {
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", label);
}

function openShareCard(items, subtitle, filename, limit = 10, full = false) {
  const modal = document.createElement("div");
  modal.className = "share-modal";
  asDialog(modal, subtitle);
  const closeRow = `<div class="share-actions"><button class="chip" data-close>Close</button></div>`;
  const opener = document.activeElement;
  const close = () => { modal.remove(); watcher.destroy(); document.removeEventListener("keydown", onKey); opener?.focus(); };
  const watcher = onBackPress(close, modal);
  const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } }; // or the browser closes the popup underneath too
  document.addEventListener("keydown", onKey);
  modal.innerHTML = `<div class="share-box"><p class="fineprint" role="status">Building your card…</p>${closeRow}</div>`;
  document.body.appendChild(modal);
  modal.tabIndex = -1;
  modal.focus(); // off the button that opened it: not onto Close, or a held Enter would open and close it in turn
  modal.addEventListener("click", (e) => { if (e.target === modal || e.target.closest("[data-close]")) close(); });
  (full ? buildFullCard(items, subtitle) : buildShareCard(items, subtitle, limit)).then((canvas) => {
    const box = modal.querySelector(".share-box");
    let url;
    try {
      url = canvas.toDataURL("image/png");
    } catch {
      box.innerHTML = `<p class="fineprint">Couldn't render the card — cover images were blocked.</p>${closeRow}`;
      return;
    }
    box.innerHTML = `<img src="${url}" alt="${subtitle}">
      <div class="share-actions">
        <a class="chip" download="${filename}" href="${url}">Download</a>
        <button class="chip" data-share>Share</button>
        <button class="chip" data-close>Close</button>
      </div>`;
    box.querySelector("[data-close]").focus();
    const shareBtn = box.querySelector("[data-share]");
    if (navigator.canShare) {
      shareBtn.addEventListener("click", () => canvas.toBlob((blob) => {
        const file = new File([blob], filename, { type: "image/png" });
        if (navigator.canShare({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
      }));
    } else {
      shareBtn.remove();
    }
  });
}

const openTopCard = (kind) => openShareCard(kind === "movies" ? movies : shows, `MY TOP 10 ${kind.toUpperCase()}`, `marvel-ranked-top10-${kind}.png`);

// Cover-card detail popup: click a poster anywhere the gallery cards appear
// and get the big-poster profile — rating, rank, phase/year, and the outside
// scores for movies.
function openDetail(title) {
  const isMovie = MOVIE_META.has(title);
  const list = isMovie ? movies : shows;
  const item = list.find((x) => x.title === title);
  const meta = item ?? MOVIE_META.get(title) ?? SHOW_META.get(title) ?? UNWATCHED_META.get(title)
    ?? LEGACY_META.get(title);
  if (!meta) return;

  let status;
  if (item) {
    const c = ratingColor(item.rating);
    status = `<div class="bigscore" style="background:${c.bg};color:${c.ink}">${item.rating}</div>
      <div class="rankline">#${item.rank} of ${list.length} ${isMovie ? "movies" : "shows"}</div>`;
  } else {
    const g = guesses[title];
    const legacy = LEGACY_META.has(title) && !unwatchedShows.includes(title);
    status = `<div class="bigscore unknown">?</div>
      <div class="rankline">${legacy ? "Legacy TV — not ranked" : "Not ranked yet"}${g != null ? ` · expecting ${g}/10` : ""}</div>`;
  }

  const facts = [];
  if (item && okRating(guesses[title])) facts.push(`You expected ${guesses[title]}/10`);
  if (meta.phase != null) facts.push(`Phase ${meta.phase}${meta.year != null ? ` · ${meta.year}` : ""}`);
  if (isMovie && IMDB[title]) facts.push(`IMDb ${IMDB[title].rating} · ${IMDB[title].votes.toLocaleString()} votes`);
  if (isMovie && RT[title]) facts.push(`Tomatometer ${RT[title].critics}% · audience ${RT[title].audience}%`);

  // Legacy seasons can only be rated once they are added.
  const last = list.length + (item ? 0 : 1);
  const rate = !item && !isMovie && !unwatchedShows.includes(title) ? "" : `
    <div class="ratepick" role="group" aria-label="My rating">${Array.from({ length: 11 }, (_, i) => 10 - i).map((r) =>
      `<button class="opt${item?.rating === r ? " sel" : ""}" data-r="${r}" aria-pressed="${item?.rating === r}"
        style="background:${RATING_COLORS[r].bg};color:${RATING_COLORS[r].ink}">${r}</button>`).join("")}<button
        class="opt clear" data-unrank aria-label="Not ranked" title="not ranked"${item ? "" : " disabled"}>?</button></div>
    ${last > 1 ? `<form class="placeform"><label>${item ? "Move to" : "Rank it"} # <input type="number" inputmode="numeric" min="1" max="${last}"
      required value="${item?.rank ?? ""}"></label><button class="cmpbtn">Move</button></form>` : ""}`;

  const src = coverThumb(COVERS[title], 250); // shown at <= 210 px; same URL as the hero
  const opener = document.activeElement;
  const modal = document.createElement("div");
  modal.className = "share-modal";
  asDialog(modal, title);
  modal.innerHTML = `<div class="share-box detail-box">
    ${src ? `<img class="detail-poster ${src.includes("logo") ? "contain" : ""}" src="${src}" alt="">` : ""}
    <h3>${title}</h3>
    ${status}
    ${rate}
    ${facts.map((f) => `<div class="factline">${f}</div>`).join("")}
    <div class="share-actions"><button class="chip" data-close>Close</button></div>
  </div>`;
  document.body.appendChild(modal);
  const close = () => { modal.remove(); watcher.destroy(); document.removeEventListener("keydown", onKey); opener?.focus(); };
  const watcher = onBackPress(close, modal);
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
  modal.querySelector("[data-close]").addEventListener("click", close);
  const put = (to, same) => { close(); if (!same) placeTitle(title, to); };
  modal.querySelector(".ratepick")?.addEventListener("click", (e) => {
    const opt = e.target.closest(".opt");
    if (opt) put(opt.dataset.r ? { rating: Number(opt.dataset.r) } : {}, item && opt.dataset.r === String(item.rating));
  });
  modal.querySelector(".placeform")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const rank = e.target.querySelector("input").valueAsNumber;
    put({ rank }, rank === item?.rank);
  });
  modal.querySelector("[data-close]").focus();
}

document.addEventListener("click", (e) => {
  const card = e.target.closest("[data-detail]");
  if (card && !e.target.closest("button")) openDetail(card.dataset.detail);
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.(".card[role=button][data-detail], [data-detail] .grip")) {
    e.preventDefault();
    openDetail(e.target.closest("[data-detail]").dataset.detail);
  }
});

// Generic column chart: values are encoded by height; the rating color is a
// redundant channel on top (same scale as every other cell on the site).
// `groups` gives phase-labeled clusters; single-group charts label each column.
function columnChart({ groups, max = 10, ticks = [0, 5, 10] }) {
  const pct = (v) => (v / max) * 100;
  const bar = (c) => `<div class="colwrap" data-tip="${c.tip}">
    <div class="colbar">${c.v === 0 && c.noStub ? "" : `<i style="height:${c.v === 0 ? "3px" : pct(c.v) + "%"};background:${c.color}"></i>`}</div>
    ${c.label != null ? `<span class="xl">${c.label}</span>` : ""}
  </div>`;
  return `<div class="chart">
    <div class="yaxis">${ticks.map((t) => `<span style="top:calc(var(--h) * ${1 - t / max})">${t}</span>`).join("")}</div>
    <div class="plotarea">
      ${ticks.map((t) => `<div class="gridline ${t === 0 ? "baseline" : ""}" style="top:calc(var(--h) * ${1 - t / max})"></div>`).join("")}
      <div class="cgroups">${groups.map((g) => `
        <div class="cgroup" style="flex:${g.cols.length};${g.color ? `--phase:${g.color}` : ""}">
          <div class="cols">${g.cols.map(bar).join("")}</div>
          ${g.label ? `<div class="glabel"><span class="dot"></span>${g.label}</div>` : ""}
        </div>`).join("")}
      </div>
    </div>
  </div>`;
}

function timelineChart(items) {
  items = items.filter((i) => i.phase != null)
    .sort((a, b) => (a.release ?? Infinity) - (b.release ?? Infinity));
  const phases = [...new Set(items.map((i) => i.phase))];
  return columnChart({
    groups: phases.map((p) => ({
      label: `Phase ${p}`,
      color: PHASE_COLORS[p],
      cols: items.filter((i) => i.phase === p).map((i) => ({
        v: i.rating,
        color: ratingColor(i.rating).bg,
        tip: `${i.title} (${i.year}) — ${i.rating}/10`,
      })),
    })),
  });
}

function statTile({ label, value, dotRating, sub }) {
  const dot = dotRating != null ? `<span class="dot" style="background:${ratingColor(dotRating).bg}"></span>` : "";
  return `<div class="tile">
    <div class="label">${label}</div>
    <div class="value">${value}</div>
    <div class="sub">${dot}${sub}</div>
  </div>`;
}

// Per-chart movies/shows/both pickers on the stats page.
const statsFilter = { dist: "both", year: "both" };
const filterSets = { movies: () => movies, shows: () => shows, both: () => [...movies, ...shows] };

// A toggle redraws the whole page, itself included: hand keyboard focus to its replacement.
$("#view").addEventListener("click", (e) => {
  const used = e.target.closest?.(".segbtn");
  if (!used) return;
  const same = Object.entries(used.dataset).map(([k, v]) => `[data-${k}="${v}"]`).join("");
  $(`#view .segbtn${same}`)?.focus({ preventScroll: true });
});

function segControl(chart) {
  return `<span class="seg">${Object.keys(filterSets).map((p) =>
    `<button class="segbtn${statsFilter[chart] === p ? " active" : ""}" data-chart="${chart}" data-pick="${p}" aria-pressed="${statsFilter[chart] === p}">${p}</button>`).join("")}</span>`;
}

const NOTHING_RANKED = `<div class="panel"><h2>Nothing ranked yet</h2>
  <p class="fineprint">Head to the Rankings tab and drag titles out of the unranked pools —
  stats appear as soon as something has a rating.</p></div>`;

// Where the bar sits for a hot or cold run is an opinion, not a constant, so
// it's a control on the page. Golden asks for at least N, cold for at most N.
const GOLDEN_LEVELS = [3, 4, 5, 6, 7, 8, 9], COLD_LEVELS = [7, 6, 5, 4, 3, 2, 1];
const streakLevel = { golden: 7, cold: 3 };

// Every longest run of consecutive releases whose ratings all pass a test —
// all of them when several tie, since picking one would hide the rest.
// Walks every film, not just the ranked ones: an unranked film is a gap in
// the record rather than a good result or a bad one, so it breaks the run.
function releaseRuns(test) {
  const rated = new Map(movies.map((m) => [m.title, m]));
  const runs = [];
  let run = [];
  for (const title of byRelease([...MOVIE_META.values()])) {
    const m = rated.get(title);
    if (!m || !test(m.rating)) { run = []; continue; }
    run.push(m);
    if (run.length === 1) runs.push(run);
  }
  const longest = Math.max(0, ...runs.map((r) => r.length));
  return longest < 2 ? [] : runs.filter((r) => r.length === longest);
}

function runStrip(films) {
  const years = [films[0].year, films[films.length - 1].year].filter(Boolean);
  const span = years.length && years[0] !== years[1] ? `${years[0]}–${years[1]}` : years[0] ?? "";
  return `<div class="runstrip">${films.map((m) => {
    const c = ratingColor(m.rating);
    const src = coverThumb(COVERS[m.title], 120);
    return `<figure title="${m.title} — ${m.rating}/10">
      ${src ? `<img src="${src}" alt="${m.title}" loading="lazy">`
        : `<span class="noimg">${m.title.replace(/[^A-Z]/g, "").slice(0, 2)}</span>`}
      <span class="score" style="background:${c.bg};color:${c.ink}">${m.rating}</span>
    </figure>`;
  }).join("")}</div>
  <p class="fineprint runspan">${films[0].title} → ${films[films.length - 1].title}${span ? ` · ${span}` : ""}</p>`;
}

// Spread: how much of the 0-10 scale someone actually uses. IMDb's ratings
// for these films sit in a narrow band, so the comparison is really "do you
// commit to an opinion" — worth saying out loud rather than implying.
const stdev = (xs) => {
  const m = avg(xs);
  return Math.sqrt(avg(xs.map((x) => (x - m) ** 2)));
};

function gradingPanel() {
  const rated = movies.filter((m) => IMDB[m.title]?.rating != null);
  if (rated.length < 3) return "";
  const mine = rated.map((m) => m.rating);
  const theirs = rated.map((m) => IMDB[m.title].rating);
  const mySpread = stdev(mine), theirSpread = stdev(theirs);
  const gap = avg(mine) - avg(theirs);
  const ratio = theirSpread ? mySpread / theirSpread : 0;
  const hottest = rated
    .map((m) => ({ m, delta: m.rating - IMDB[m.title].rating }))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];
  const src = coverThumb(COVERS[hottest.m.title], 120);
  const c = ratingColor(hottest.m.rating);
  return `
    <div class="panel">
      <h2>How you grade <span class="note">against IMDb · ${rated.length} films</span></h2>
      <div class="gradepair">
        <div><span class="big">±${fmt(mySpread)}</span><span class="sub">your spread</span></div>
        <div><span class="big">±${fmt(theirSpread)}</span><span class="sub">IMDb voters</span></div>
      </div>
      <p class="fineprint">You swing ${fmt(ratio)}× as wide as the crowd, and rate
        ${gap === 0 ? "dead level with them" : `${fmt(Math.abs(gap))} ${gap > 0 ? "higher" : "lower"} on average`}.</p>
      <h2 class="subheading">Hottest take</h2>
      <div class="taker">
        ${src ? `<img src="${src}" alt="" loading="lazy">` : ""}
        <div class="takertext">
          <div class="takertitle">${hottest.m.title}</div>
          <div class="fineprint">you <span class="score" style="background:${c.bg};color:${c.ink}">${hottest.m.rating}</span>
            · IMDb ${IMDB[hottest.m.title].rating} ·
            ${fmt(Math.abs(hottest.delta))} apart, ${hottest.delta > 0 ? "in its favour" : "against it"}</div>
        </div>
      </div>
    </div>`;
}

// One year's movies and shows on one list, best first. The two lists are ranked
// apart, so equal ratings keep their own order, movies before shows.
function yearList(year) {
  return [...byRank(movies), ...byRank(shows)].filter((i) => i.year === year)
    .sort((a, b) => b.rating - a.rating).map((i, k) => ({ ...i, rank: k + 1 }));
}

const ratedYears = () => [...new Set([...movies, ...shows].map((i) => i.year).filter(Boolean))].sort((a, b) => b - a);
let yearPick = null; // null = defaultYear()
// The newest year with a few titles rated: one January show isn't "your year" yet.
const defaultYear = (years) => years.find((y) => yearList(y).length >= 3) ?? years[0];

function yearPanel() {
  const years = ratedYears();
  if (!years.length) return "";
  const year = years.includes(yearPick) ? yearPick : defaultYear(years);
  const list = yearList(year);
  return `
    <div class="panel yearpanel">
      <h2>Your year in Marvel <select aria-label="Year">${years.map((y) =>
        `<option${y === year ? " selected" : ""}>${y}</option>`).join("")}</select>
        ${avgChip(list)}<button class="avgchip cardbtn" data-year="${year}" title="make a shareable image of this year">${year} card</button></h2>
      ${list.map((i) => meterRow(i)).join("")}
    </div>
    <div class="section-gap"></div>`;
}

// Titles rated after an expected rating was picked for them, biggest surprise first.
const EXPECTED = {
  score: (m) => guesses[m.title],
  display: (m) => guesses[m.title],
  rowTip: (m) => `${m.title} — rated ${m.rating}, expected ${guesses[m.title]}`,
};
function expectedPanel() {
  const off = (m) => m.rating - guesses[m.title];
  const items = [...byRank(movies), ...byRank(shows)].filter((m) => okRating(guesses[m.title]))
    .sort((a, b) => Math.abs(off(b)) - Math.abs(off(a)));
  if (!items.length) return "";
  const gap = avg(items.map(off));
  return `
    <div class="panel vspanel">
      <h2>Did it live up to it? <span class="note">your rating against the one you expected</span></h2>
      <div class="vsrow vshead"><span class="title"></span><span>Rated</span><span>Guess</span><span>&Delta;</span></div>
      ${items.map((m) => vsRow(EXPECTED, m)).join("")}
      <p class="fineprint">${items.length} title${items.length === 1 ? "" : "s"}, ${gap === 0 ? "just what you expected"
        : `${fmt(Math.abs(gap))} ${gap > 0 ? "better" : "worse"} than you expected`}${items.length === 1 ? "" : " on average"}.</p>
    </div>
    <div class="section-gap"></div>`;
}

function levelControl(kind, levels, label) {
  return `<span class="seg">${levels.map((n) =>
    `<button class="segbtn${streakLevel[kind] === n ? " active" : ""}" data-streak="${kind}" data-level="${n}" aria-pressed="${streakLevel[kind] === n}">${label(n)}</button>`)
    .join("")}</span>`;
}

function streakSection(kind, heading, levels, label, bar, runs) {
  return `
    <h2 class="subheading">${heading} ${levelControl(kind, levels, label)}</h2>
    <p class="fineprint">${runs.length
      ? `${runs[0].length} in a row rated ${bar}${runs.length > 1 ? ` · ${runs.length} runs tied` : ""}`
      : `Nothing back to back rated ${bar}`}</p>
    ${runs.map(runStrip).join("")}`;
}

function streaksPanel() {
  const golden = releaseRuns((r) => r >= streakLevel.golden);
  const cold = releaseRuns((r) => r <= streakLevel.cold);
  // An empty section is worth showing when a different bar would fill it —
  // that's what the buttons are for. A board with no back-to-back films at
  // any setting has nothing to offer, so the panel stays away entirely.
  const anywhere = GOLDEN_LEVELS.some((n) => releaseRuns((r) => r >= n).length) ||
    COLD_LEVELS.some((n) => releaseRuns((r) => r <= n).length);
  if (!anywhere) return "";
  return `
    <div class="panel">
      <h2>Streaks <span class="note">movies in release order · an unranked film breaks the run</span></h2>
      ${streakSection("golden", "Golden run", GOLDEN_LEVELS, (n) => `${n}+`, `${streakLevel.golden}+`, golden)}
      ${streakSection("cold", "Cold streak", COLD_LEVELS, (n) => `≤${n}`, `${streakLevel.cold} or less`, cold)}
    </div>`;
}

function renderStats() {
  const groupStats = (raw, key) => {
    const items = raw.filter((i) => i[key] != null);
    return [...new Set(items.map((i) => i[key]))].map((k) => {
      const xs = items.filter((i) => i[key] === k);
      return { key: k, average: avg(xs.map((i) => i.rating)), count: xs.length };
    }).sort((a, b) => b.average - a.average);
  };

  // Phase and year tiles are movies only. A phase (or a year) is remembered
  // for its films, and the shows that landed in it would otherwise swing the
  // average around. The charts below still have their own movies/shows/both
  // pickers.
  const byPhase = groupStats(movies, "phase");
  const byYear = groupStats(movies, "year");
  const movieAvg = avg(movies.map((m) => m.rating));
  const showAvg = avg(shows.map((s) => s.rating));
  // With one phase or year rated, best and worst would be the same tile twice.
  const bestPhase = byPhase[0], worstPhase = byPhase.length > 1 && byPhase[byPhase.length - 1];
  const bestYear = byYear[0], worstYear = byYear.length > 1 && byYear[byYear.length - 1];
  const tiles = [
    movies.length && { label: "Movie average", value: fmt(movieAvg), dotRating: movieAvg, sub: `${movies.length} film${movies.length === 1 ? "" : "s"}` },
    shows.length && { label: "Show average", value: fmt(showAvg), dotRating: showAvg, sub: `${shows.length} show${shows.length === 1 ? "" : "s"}` },
    bestPhase && { label: "Best phase", value: `Phase ${bestPhase.key}`, dotRating: bestPhase.average, sub: `${fmt(bestPhase.average)} average · ${bestPhase.count} film${bestPhase.count === 1 ? "" : "s"}` },
    worstPhase && { label: "Worst phase", value: `Phase ${worstPhase.key}`, dotRating: worstPhase.average, sub: `${fmt(worstPhase.average)} average · ${worstPhase.count} film${worstPhase.count === 1 ? "" : "s"}` },
    bestYear && { label: "Best year", value: bestYear.key, dotRating: bestYear.average, sub: `${fmt(bestYear.average)} average · ${bestYear.count} film${bestYear.count === 1 ? "" : "s"}` },
    worstYear && { label: "Worst year", value: worstYear.key, dotRating: worstYear.average, sub: `${fmt(worstYear.average)} average · ${worstYear.count} film${worstYear.count === 1 ? "" : "s"}` },
  ].filter(Boolean);

  // Rating distribution: how many titles landed on each 0-10 score.
  const distItems = filterSets[statsFilter.dist]();
  const counts = Array.from({ length: 11 }, (_, r) => distItems.filter((i) => i.rating === r).length);
  const maxCount = Math.max(1, ...counts); // an empty pick would divide by zero
  const histogram = columnChart({
    max: maxCount,
    ticks: [...new Set([0, Math.ceil(maxCount / 2), maxCount])],
    groups: [{
      cols: counts.map((n, r) => ({
        v: n, noStub: true, label: r, color: RATING_COLORS[r].bg,
        tip: `Rated ${r} — ${n} title${n === 1 ? "" : "s"}`,
      })),
    }],
  });

  // Average rating for everything watched, per release year (gap years stay
  // as empty slots so the time axis stays linear).
  const yearItems = filterSets[statsFilter.year]().filter((i) => i.year != null);
  const years = yearItems.map((i) => i.year);
  const yearRange = [];
  for (let y = Math.min(...years); y <= Math.max(...years); y++) yearRange.push(y);
  const yearChart = columnChart({
    groups: [{
      cols: yearRange.map((y) => {
        const xs = yearItems.filter((i) => i.year === y);
        if (!xs.length) return { v: 0, noStub: true, label: `’${String(y).slice(2)}`, tip: `${y} — nothing rated` };
        const a = avg(xs.map((i) => i.rating));
        return {
          v: a, color: ratingColor(a).bg, label: `’${String(y).slice(2)}`,
          tip: `${y} — ${fmt(a)} average · ${xs.length} title${xs.length === 1 ? "" : "s"}`,
        };
      }),
    }],
  });

  const streaks = streaksPanel(), grading = gradingPanel();

  return `
    <div class="tiles">${tiles.map(statTile).join("")}</div>
    <div class="panel"><h2>Ratings in release order <span class="note">movies</span></h2>
      ${timelineChart(movies)}
      <h2 class="subheading">Ratings in release order <span class="note">shows</span></h2>
      ${timelineChart(shows)}
    </div>
    <div class="grid-2 section-gap">
      <div class="panel"><h2>Rating distribution ${segControl("dist")}</h2>${histogram}</div>
      <div class="panel"><h2>Average by year ${segControl("year")}</h2>${yearChart}</div>
    </div>
    ${streaks || grading ? `<div class="grid-2 section-gap">${streaks}${grading}</div>` : ""}
    <div class="section-gap"></div>`;
}

function phaseAverages(items, unit) {
  return [1, 2, 3, 4, 5, 6]
    .map((p) => {
      const xs = items.filter((i) => i.phase === p);
      return { name: `Phase ${p}`, average: avg(xs.map((i) => i.rating)), count: xs.length };
    })
    .filter((p) => p.count > 0)
    .map((p) => meterRow({ rank: "", title: p.name, rating: fmt(p.average), tag: `${p.count} ${p.count === 1 ? unit.replace(/s$/, "") : unit}` }))
    .join("");
}

// Phases ranked by where their films sit on the movie board: mean board
// place (#1 = best) per phase, lowest first. Unranked films aren't in the list.
function phaseRanks(list) {
  const byPhase = new Map();
  list.forEach((m, i) => {
    if (m.phase == null) return;
    if (!byPhase.has(m.phase)) byPhase.set(m.phase, []);
    byPhase.get(m.phase).push({ title: m.title, rank: i + 1 });
  });
  return [...byPhase].map(([phase, xs]) => ({
    phase, count: xs.length, average: avg(xs.map((x) => x.rank)),
    best: xs[0], worst: xs[xs.length - 1],
  })).sort((a, b) => a.average - b.average || a.phase - b.phase);
}

function phaseRanksPanel() {
  const ranked = phaseRanks(movies);
  if (!ranked.length) return "";
  return `<div class="panel"><h2>Your phases ranked <span class="note">movies</span></h2>
    <div class="phaserank">${ranked.map((p, i) => `
      <div class="pr-row" style="--phase:${PHASE_COLORS[p.phase] ?? "#8a8781"}">
        <span class="rank">${i + 1}</span>
        <span class="pr-main">
          <span class="pr-name">Phase ${p.phase} <span class="pr-count">${p.count} film${p.count === 1 ? "" : "s"}</span></span>
          <span class="pr-meta">Best: ${p.best.title} (#${p.best.rank})</span>
          <span class="pr-meta">Worst: ${p.worst.title} (#${p.worst.rank})</span>
        </span>
        <span class="pr-avg"><span class="pr-num">#${p.average.toFixed(1)}</span><span class="pr-lbl">avg rank</span></span>
      </div>`).join("")}</div>
    <p class="fineprint">Average of your movie-board rank (#1 = best of ${movies.length}) for each ranked film in the phase; lowest average first. Unranked films are skipped.</p>
  </div><div class="section-gap"></div>`;
}

// Franchise members are derived from titles so their averages track live
// rating edits. FRANCHISES' rating lists in data.js are only a fallback for franchises
// whose titles we fail to match.
const FRANCHISE_EXTRAS = {
  "Hulk": ["The Incredible Hulk"],
  "Captain Marvel": ["The Marvels"],
};

function franchiseRatings(name) {
  const norm = (s) => s.toLowerCase().replace(/&/g, "and");
  const n = norm(name);
  const extras = new Set(FRANCHISE_EXTRAS[name] ?? []);
  return movies.filter((m) => {
    if (extras.has(m.title)) return true;
    const t = norm(m.title);
    return t === n || t === `the ${n}` ||
      t.startsWith(`${n}:`) || t.startsWith(`${n} `) ||
      t.startsWith(`the ${n}:`) || t.startsWith(`the ${n} `);
  })
    // Release order, not rank order: the list of scores reads as the run of
    // a franchise over time, so it has to follow the films, not the board.
    .sort((a, b) => (a.release ?? Infinity) - (b.release ?? Infinity))
    .map((m) => m.rating);
}

function renderPhases() {
  if (!movies.length && !shows.length) { $("#view").innerHTML = NOTHING_RANKED; return; }
  // Franchises with no ranked member simply don't appear yet.
  const franchises = FRANCHISES.map((f) => ({ name: f.name, ratings: franchiseRatings(f.name) }))
    .filter((f) => f.ratings.length)
    .map((f) => ({ ...f, average: avg(f.ratings) }))
    .sort((a, b) => b.average - a.average);
  $("#view").innerHTML = `
    ${renderStats()}
    ${yearPanel()}
    ${expectedPanel()}
    ${phaseRanksPanel()}
    <div class="grid-2">
      <div class="panel"><h2>Phase averages <span class="note">movies</span></h2>
        ${phaseAverages(movies, "films")}
        <h2 class="subheading">Phase averages <span class="note">shows</span></h2>
        ${phaseAverages(shows, "shows")}
      </div>
      <div class="panel"><h2>Franchise averages</h2>
        ${franchises.map((f) => meterRow({ rank: "", title: f.name, rating: fmt(f.average), tag: f.ratings.join(" · ") })).join("")}
      </div>
    </div>`;
  $("#view").querySelectorAll(".segbtn[data-chart]").forEach((b) =>
    b.addEventListener("click", () => { statsFilter[b.dataset.chart] = b.dataset.pick; renderPhases(); }));
  $("#view").querySelectorAll(".segbtn[data-streak]").forEach((b) =>
    b.addEventListener("click", () => { streakLevel[b.dataset.streak] = +b.dataset.level; renderPhases(); }));
  $(".yearpanel select")?.addEventListener("change", (e) => {
    yearPick = +e.target.value;
    renderPhases();
    $(".yearpanel select").focus(); // the redraw replaced the one in use
  });
  $(".yearpanel .cardbtn")?.addEventListener("click", (e) => {
    const { year } = e.currentTarget.dataset;
    openShareCard(yearList(+year), `MY ${year} IN MARVEL`, `marvel-ranked-${year}.png`, 10, true);
  });
}

function vsRow(cfg, m) {
  const theirs10 = cfg.score(m);
  const mine = ratingColor(m.rating), theirs = ratingColor(theirs10);
  const delta = m.rating - theirs10;
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "";
  return `<div class="vsrow" title="${cfg.rowTip(m)}">
    <span class="title">${m.title}</span>
    <span class="cell" style="background:${mine.bg};color:${mine.ink}">${m.rating}</span>
    <span class="cell" style="background:${theirs.bg};color:${theirs.ink}">${cfg.display(m)}</span>
    <span class="delta">${sign}${fmt(Math.abs(delta))}</span>
  </div>`;
}

// Pearson on the raw scores, Spearman on ranks (average ranks for ties).
function pearson(xs, ys) {
  const mx = avg(xs), my = avg(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
}

function toRanks(xs) {
  const sorted = xs.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const ranks = Array(xs.length);
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1][0] === sorted[i][0]) j++;
    for (let k = i; k <= j; k++) ranks[sorted[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return ranks;
}

// Scatter of my rating against another source's, both on the 0-10 scale so
// the diagonal marks perfect agreement. Dot color repeats my rating (the
// site-wide scale); position is the real encoding.
function scatterChart(pairs, xLabel, who) {
  const W = 460, H = 430, L = 30, R = 14, T = 16, B = 34;
  const sx = (v) => L + (v / 10) * (W - L - R);
  const sy = (v) => H - B - (v / 10) * (H - T - B);
  const ticks = [0, 2, 4, 6, 8, 10];
  const grid = ticks.map((t) => `
    <line class="grid" x1="${sx(0)}" y1="${sy(t)}" x2="${sx(10)}" y2="${sy(t)}"/>
    <line class="grid" x1="${sx(t)}" y1="${sy(0)}" x2="${sx(t)}" y2="${sy(10)}"/>
    <text class="tick" x="${L - 6}" y="${sy(t)}" text-anchor="end" dominant-baseline="middle">${t}</text>
    <text class="tick" x="${sx(t)}" y="${H - B + 14}" text-anchor="middle">${t}</text>`).join("");
  const dots = pairs.map((p) => `
    <g data-tip="${p.tip}">
      <circle class="hit" cx="${sx(p.theirs)}" cy="${sy(p.mine)}" r="12" fill="transparent"/>
      <circle cx="${sx(p.theirs)}" cy="${sy(p.mine)}" r="5" fill="${ratingColor(p.mine).bg}"/>
    </g>`).join("");
  return `<svg class="vsscatter" viewBox="0 0 ${W} ${H}" role="img"
      aria-label="Scatter plot of my ratings against ${who} ratings">
    ${grid}
    <line class="diag" x1="${sx(0)}" y1="${sy(0)}" x2="${sx(10)}" y2="${sy(10)}"/>
    <text class="hint" x="${sx(1.6)}" y="${sy(8.9)}">I liked it more</text>
    <text class="hint" x="${sx(9.9)}" y="${sy(0.4)}" text-anchor="end">${who} liked it more</text>
    ${dots}
    <text class="axis" x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">${xLabel}</text>
    <text class="axis" x="12" y="${(T + H - B) / 2}" text-anchor="middle"
      transform="rotate(-90 12 ${(T + H - B) / 2})">My rating</text>
  </svg>`;
}

// Everything the vs-X tabs need to know about a ratings source. score() puts
// the source on my 0-10 scale; display() is what its table cell shows.
const VS_SOURCES = {
  imdb: {
    name: "IMDb", col: "IMDb", who: "IMDb",
    heading: "Me vs the crowd",
    xLabel: "IMDb rating",
    score: (m) => IMDB[m.title]?.rating,
    display: (m) => `${IMDB[m.title].rating}`,
    rowTip: (m) => `${m.title} — me ${m.rating}, IMDb ${IMDB[m.title].rating} (${IMDB[m.title].votes.toLocaleString()} votes)`,
    fineprint: () => `IMDb ratings snapshot ${IMDB_SNAPSHOT} — refresh with <code>scripts/fetch-imdb.mjs</code>.
      Shows are left out: IMDb doesn't rate individual seasons.`,
  },
  rt: {
    name: "RT Critics", col: "RT", who: "Critics",
    heading: "Me vs the critics",
    xLabel: "Tomatometer ÷ 10",
    score: (m) => RT[m.title] ? RT[m.title].critics / 10 : undefined,
    display: (m) => `${RT[m.title].critics}%`,
    rowTip: (m) => `${m.title} — me ${m.rating}, Tomatometer ${RT[m.title].critics}%, audience ${RT[m.title].audience}%`,
    fineprint: () => `Rotten Tomatoes Tomatometer snapshot ${RT_SNAPSHOT} — refresh with <code>scripts/fetch-rt.mjs</code>.
      Movies only; &Delta; compares my rating with the Tomatometer &divide; 10.`,
  },
  rtAud: {
    name: "RT Audience", col: "Aud", who: "Audience",
    heading: "Me vs the audience",
    xLabel: "Popcornmeter ÷ 10",
    score: (m) => RT[m.title]?.audience != null ? RT[m.title].audience / 10 : undefined,
    display: (m) => `${RT[m.title].audience}%`,
    rowTip: (m) => `${m.title} — me ${m.rating}, audience ${RT[m.title].audience}%, Tomatometer ${RT[m.title].critics}%`,
    fineprint: () => `Rotten Tomatoes Popcornmeter snapshot ${RT_SNAPSHOT} — refresh with <code>scripts/fetch-rt.mjs</code>.
      Movies only; &Delta; compares my rating with the Popcornmeter &divide; 10.`,
  },
};

const vsSortState = { imdb: "theirs", rt: "theirs", rtAud: "theirs" };
let vsSource = "imdb";

function renderVsSource(id) {
  const cfg = VS_SOURCES[id];
  const rated = movies.filter((m) => cfg.score(m) != null);
  if (!rated.length) {
    $("#view").innerHTML = `
      <div class="vsswitch"><span class="seg">${Object.entries(VS_SOURCES).map(([sid, s]) =>
        `<button class="segbtn${sid === id ? " active" : ""}" data-src="${sid}" aria-pressed="${sid === id}">${s.name}</button>`).join("")}</span></div>
      ${NOTHING_RANKED}`;
    $("#view").querySelectorAll(".vsswitch .segbtn").forEach((btn) =>
      btn.addEventListener("click", () => { vsSource = btn.dataset.src; renderVsSource(vsSource); }));
    return;
  }
  const pairs = rated.map((m) => ({ m, title: m.title, mine: m.rating, theirs: cfg.score(m) }));
  const mine = pairs.map((p) => p.mine), theirs = pairs.map((p) => p.theirs);
  const r = pearson(mine, theirs);
  const rho = pearson(toRanks(mine), toRanks(theirs));
  const corr = (v) => (Number.isFinite(v) ? v.toFixed(2) : "–"); // one film, or all rated the same
  const gap = avg(theirs) - avg(mine);
  const tiles = [
    { label: "Correlation", value: corr(r), sub: `Pearson r · ${pairs.length} movie${pairs.length === 1 ? "" : "s"}` },
    { label: "Rank agreement", value: corr(rho), sub: "Spearman ρ" },
    { label: gap >= 0 ? "Tougher grader" : "Softer grader", value: `${gap >= 0 ? "−" : "+"}${fmt(Math.abs(gap))}`, sub: `my avg ${fmt(avg(mine))} vs ${cfg.col} ${fmt(avg(theirs))}` },
  ];

  // Stretch the source's compressed scale onto mine: its lowest-rated movie
  // becomes a 0 and its highest a 10, everything else in proportion.
  const lo = Math.min(...theirs), hi = Math.max(...theirs);
  const adjust = (v) => (hi > lo ? ((v - lo) / (hi - lo)) * 10 : 5);
  const rawPairs = pairs.map((p) => ({ ...p, tip: `${p.title} — me ${p.mine}, ${cfg.col} ${cfg.display(p.m)}` }));
  const adjPairs = pairs.map((p) => ({
    ...p, theirs: adjust(p.theirs),
    tip: `${p.title} — me ${p.mine}, ${cfg.col} ${cfg.display(p.m)} → ${fmt(adjust(p.theirs))} adjusted`,
  }));

  const sorts = {
    me: { note: "movies sorted by my rating", key: (m) => m.rating },
    theirs: { note: `movies sorted by ${cfg.name} rating`, key: cfg.score },
    delta: { note: `movies sorted by disagreement with ${cfg.name}`, key: (m) => Math.abs(m.rating - cfg.score(m)) },
  };
  const { note, key } = sorts[vsSortState[id]];
  const rows = [...rated].sort((a, b) => key(b) - key(a));
  const head = (sid, label) =>
    `<button type="button" class="vscol${vsSortState[id] === sid ? " active" : ""}" data-sort="${sid}" aria-pressed="${vsSortState[id] === sid}">${label}</button>`;
  $("#view").innerHTML = `
    <div class="vsswitch"><span class="seg">${Object.entries(VS_SOURCES).map(([sid, s]) =>
      `<button class="segbtn${sid === id ? " active" : ""}" data-src="${sid}" aria-pressed="${sid === id}">${s.name}</button>`).join("")}</span></div>
    <div class="tiles vstiles">${tiles.map(statTile).join("")}</div>
    <div class="grid-2 vscharts">
      <div class="panel">
        <h2>${cfg.heading} <span class="note">each dot is a movie · the line is perfect agreement</span></h2>
        ${scatterChart(rawPairs, cfg.xLabel, cfg.who)}
      </div>
      <div class="panel">
        <h2>Adjusted to my scale <span class="note">${cfg.col} stretched so its lowest is 0, highest 10</span></h2>
        ${scatterChart(adjPairs, `${cfg.xLabel}, stretched to 0–10`, cfg.who)}
      </div>
    </div>
    <div class="panel vspanel section-gap">
      <h2>Hot takes <span class="note">${note}</span></h2>
      <div class="vsrow vshead">
        <span class="title"></span>${head("me", "Me")}${head("theirs", cfg.col)}${head("delta", "&Delta;")}
      </div>
      ${rows.map((m) => vsRow(cfg, m)).join("")}
      <p class="fineprint">${cfg.fineprint()}</p>
    </div>`;
  $("#view").querySelectorAll(".vshead .vscol").forEach((el) =>
    el.addEventListener("click", () => { vsSortState[id] = el.dataset.sort; renderVsSource(id); $(`.vscol[data-sort="${el.dataset.sort}"]`).focus(); }));
  $("#view").querySelectorAll(".vsswitch .segbtn").forEach((btn) =>
    btn.addEventListener("click", () => { vsSource = btn.dataset.src; renderVsSource(vsSource); }));
}

// The pre-Disney+ era, parked on its own page: no ratings and no effect on
// any stats until a season is added by hand. Watch one and "+ add" drops it
// into the unranked show pool, where it behaves like any other show; the
// card here then says so, and can put it back.
const legacyState = (title) =>
  shows.some((s) => s.title === title) ? "ranked"
    : unwatchedShows.includes(title) ? "added" : "off";

function addLegacy(title) {
  if (!LEGACY_META.has(title) || legacyState(title) !== "off") return;
  const snap = snapshotState();
  // At the top of the pool rather than in release order: it was just added
  // by hand, and the next thing to do is drag it into the list.
  unwatchedShows = [title, ...unwatchedShows];
  saveEdits();
  offerUndo(snap);
  renderLegacy();
  refocus(".legacybtn", title);
}

function removeLegacy(title) {
  const snap = snapshotState();
  const at = shows.findIndex((s) => s.title === title);
  if (at >= 0) {
    shows.splice(at, 1);
    shows.forEach((s, i) => (s.rank = i + 1));
  }
  unwatchedShows = unwatchedShows.filter((t) => t !== title);
  saveEdits();
  offerUndo(snap);
  renderLegacy();
  refocus(".legacybtn", title);
}

function renderLegacy() {
  const phases = [...new Set(LEGACY_SHOWS.map((s) => s.phase))].filter((p) => p != null);
  const added = LEGACY_SHOWS.filter((s) => legacyState(s.title) !== "off").length;
  const action = (title) => {
    const state = legacyState(title);
    if (state === "off") {
      return `<button class="legacybtn" data-add="${title}"
        title="add it to the show rankings">+ add</button>`;
    }
    const item = shows.find((s) => s.title === title);
    return `<button class="legacybtn on" data-remove="${title}"
      title="take it back out of the show rankings">${item ? `#${item.rank}` : "added"} ✓</button>`;
  };
  $("#view").innerHTML = `
    <div class="panel legacywrap">
      <h2>Legacy TV <span class="note">${LEGACY_SHOWS.length} seasons from the pre-Disney+ era —
        separate from the rankings${added ? `, ${added} added so far` : ", until you add one"}</span></h2>
      ${phases.map((p) => {
        const entries = LEGACY_SHOWS.filter((s) => s.phase === p);
        return `
        <section class="phase-block">
          <h3 style="--phase:${PHASE_COLORS[p]}"><span class="dot"></span>Phase ${p}
            <span class="note">${entries.length} season${entries.length === 1 ? "" : "s"}</span></h3>
          <div class="covers">${entries.map((s) =>
            coverCard({ title: s.title, phase: p, rating: null, action: action(s.title) })).join("")}</div>
        </section>`;
      }).join("")}
      <p class="fineprint">Added seasons join the show pool on the Rankings tab — drag one up into
        the list to score it. Nothing here counts toward any average until you do.</p>
    </div>`;
  // The whole card opens the detail popup, so the button has to keep its
  // click to itself.
  $("#view").querySelectorAll("[data-add]").forEach((b) =>
    b.addEventListener("click", (e) => { e.stopPropagation(); addLegacy(b.dataset.add); }));
  $("#view").querySelectorAll("[data-remove]").forEach((b) =>
    b.addEventListener("click", (e) => { e.stopPropagation(); removeLegacy(b.dataset.remove); }));
}

// Drag-to-rank picture lists: the Spider-Man, Heroes and Villains tabs are
// the same widget over a different roster. Each ordering is its own thing —
// separate from the MCU rankings and their averages — and rides in
// the guesses store under a reserved key (title lookups never collide with a
// leading "__").
//
// A saved order is kept even when the roster changes underneath it: known
// entries hold their places and anything new lands at the bottom, so adding
// a character never wipes a hand-made ranking.
function rosterOrder(storeKey, keys) {
  const saved = Array.isArray(guesses[storeKey]) ? guesses[storeKey] : [];
  const known = new Set(keys);
  const kept = saved.filter((k, i) => known.has(k) && saved.indexOf(k) === i);
  const held = new Set(kept);
  return [...kept, ...keys.filter((k) => !held.has(k))];
}

// cfg: { storeKey, entries: [{ key, name, sub, color, img }], heading, note,
//        cardTitle, cardFile, cardLimit, fineprint }
// cfg.pool: entries with no saved place sit unnumbered in a "Not ranked yet"
// list (entries order) instead of being numbered at the bottom.
function renderRoster(cfg) {
  const all = rosterOrder(cfg.storeKey, cfg.entries.map((e) => e.key));
  const saved = new Set(Array.isArray(guesses[cfg.storeKey]) ? guesses[cfg.storeKey] : []);
  const order = cfg.pool ? all.filter((k) => saved.has(k)) : all;
  const unranked = cfg.pool ? all.filter((k) => !saved.has(k)) : [];
  const byKey = new Map(cfg.entries.map((e) => [e.key, e]));
  const row = (key, rank) => {
    const e = byKey.get(key);
    return `<div class="rosterrow" data-drag data-title="${key}">
          <span class="rank">${rank}</span>
          <div class="card" style="--phase:${e.color}">
            ${e.img ? `<img src="${e.thumb ?? e.img}" alt="" loading="lazy">` : `<span class="noimg">${e.name.slice(0, 2).toUpperCase()}</span>`}
            <span class="meta">
              <span class="name grip" ${gripAttrs(`${e.name}, ${rank === "–" ? "not ranked" : `number ${rank}`},`)}>${e.name}</span>
              <span class="era">${e.sub}</span>
            </span>
          </div>
        </div>`;
  };
  $("#view").innerHTML = `
    <div class="panel rosterwrap">
      <h2>${cfg.heading} <button class="avgchip cardbtn" id="roster-h2h"
        title="rank by picking one at a time instead of dragging">head to head</button>${order.length ? `<button class="avgchip cardbtn" id="roster-card"
        title="make a shareable top-${cfg.cardLimit} image">top ${Math.min(cfg.cardLimit, order.length)} card</button>` : ""}<span class="note">${cfg.note}</span></h2>
      <div class="rosterlist${cfg.portraits ? " portraits" : ""}${cfg.pool ? " droplist" : ""}" data-empty="${cfg.emptyHint ?? ""}">${order.map((key, i) => row(key, i + 1)).join("")}</div>
      ${cfg.pool && unranked.length ? `<h2 class="subheading">Not ranked yet <span class="note">${unranked.length} · release order · drag one up to rank it</span></h2>
      <div class="rosterlist pool">${unranked.map((key) => row(key, "–")).join("")}</div>` : ""}
      <p class="fineprint">${cfg.fineprint}</p>
    </div>`;
  const list = $("#view").querySelector(".rosterlist");
  makeDraggable([list, $("#view").querySelector(".rosterlist.pool")], () => {
    const snap = snapshotState();
    guesses[cfg.storeKey] = [...list.children].filter((el) => el.dataset.title).map((el) => el.dataset.title);
    pushGuesses();
    offerUndo(snap);
    views[currentView]();
  });
  $("#roster-card")?.addEventListener("click", () =>
    openShareCard(order.map((key, i) => ({ title: key, rank: i + 1 })),
      cfg.cardTitle, cfg.cardFile, cfg.cardLimit));
  $("#roster-h2h")?.addEventListener("click", () => openHeadToHead(cfg, [...order, ...unranked]));
}

// Head-to-head: dragging 57 characters into order is a slog, so this asks
// "which one?" instead. The list's current order seeds the ratings, so every
// answer refines what's there rather than starting from noise — a dozen
// matchups already move things, and there's no finish line to reach. Elo
// keeps it honest: beating something far above you is worth several places,
// beating the item below you is worth almost nothing.
const H2H_SEED_SPREAD = 8; // rating points per starting place
// Elo's K, per entry: big while an entry is new and its place is really just
// the old list's opinion, settling as it earns one of its own.
const h2hStep = (matches) => 20 + 60 / (1 + matches);

const pairKey = (a, b) => [a, b].sort().join("|");

// "Settle the order" asks only about neighbours with the same rating, so ratings never change.
// From the top, the first such pair not asked yet: each answer works like one step of sorting
// by hand. rating: title -> stars.
const H2H_TIED_ROUNDS = 10;
function tiedPair(order, rating, faced) {
  const i = order.findIndex((k, n) => rating.has(order[n + 1]) && rating.get(k) === rating.get(order[n + 1]) && !faced.has(pairKey(k, order[n + 1])));
  return i < 0 ? null : [order[i], order[i + 1]];
}

// A head-to-head redraw replaces every button. The arrow keys pick from
// anywhere in the popup, so whoever is on Apply, Cancel or skip stays there;
// after a pick (or from outside) focus goes to the new matchup's first pick.
const H2H_KEEP_FOCUS = ["[data-apply]", "[data-cancel]", ".h2hskip", ".h2hback"];
function h2hKeptFocus(active, modal) {
  return active && modal.contains(active) ? H2H_KEEP_FOCUS.find((s) => active.matches(s)) : undefined;
}

// cfg.tied (title -> rating) + cfg.faced + cfg.apply: the "Settle the order" kind, see tiedPair.
function openHeadToHead(cfg, order) {
  const byKey = new Map(cfg.entries.map((e) => [e.key, e]));
  const mid = (order.length - 1) / 2;
  let rating = new Map(order.map((k, i) => [k, 1500 + (mid - i) * H2H_SEED_SPREAD]));
  let seen = new Map(order.map((k) => [k, 0]));
  let streak = new Map(order.map((k) => [k, 0]));
  let faced = new Set(cfg.faced);
  const standing = () => [...rating.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  // A pool entry nobody picked or beat stays "Not ranked yet".
  const placed = new Set(cfg.pool ? [].concat(guesses[cfg.storeKey] ?? []) : order);
  const ranked = () => standing().filter((k) => placed.has(k) || seen.get(k));
  const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];
  let rounds = 0;
  let pair = null;
  let askedAt = 0; // when the matchup on screen was drawn
  const taken = []; // everything as it was before each answer, so a wrong tap can be taken back
  const remember = () => taken.push({ rating: new Map(rating), seen: new Map(seen), streak: new Map(streak), faced: new Set(faced), rounds, pair });

  // Ask about the least-seen entry, against a neighbour in the current
  // standing: those are the pairs whose answer actually reorders anything.
  // The window widens only when the near ones are used up.
  function nextPair() {
    const rank = standing();
    if (cfg.tied) return taken.length < H2H_TIED_ROUNDS ? tiedPair(rank, cfg.tied, faced) : null;
    const pos = new Map(rank.map((k, i) => [k, i]));
    const fewest = Math.min(...seen.values());
    // Normally a random least-seen entry; the rest of the standings are a
    // fallback, so "no matchups left" is only reported when that is true —
    // one entry having faced everyone doesn't end the session.
    for (const a of [pick(rank.filter((k) => seen.get(k) <= fewest + 1)), ...rank]) {
      // A settled entry meets a neighbour: that's the matchup whose answer
      // isn't already implied by the list. An entry on a run of wins (or
      // losses) is in the wrong place rather than on form, so it meets
      // someone that far up — further with each win — and a badly misplaced
      // one climbs in a few taps instead of a few dozen.
      const run = streak.get(a) ?? 0;
      const target = pos.get(a) - Math.sign(run) * Math.max(0, Math.abs(run) - 1) * 9;
      const options = rank
        .filter((k) => k !== a && !faced.has(pairKey(a, k)))
        .sort((x, y) => Math.abs(pos.get(x) - target) - Math.abs(pos.get(y) - target));
      if (options.length) {
        const b = pick(options.slice(0, 4));
        return Math.random() < 0.5 ? [a, b] : [b, a];
      }
    }
    return null; // everything has faced everything
  }

  const opener = document.activeElement;
  const modal = document.createElement("div");
  modal.className = "share-modal h2h-modal";
  asDialog(modal, cfg.h2hPrompt);
  document.body.appendChild(modal);

  function draw(flash = "") {
    askedAt = performance.now();
    const [a, b] = pair ?? [];
    const kept = h2hKeptFocus(document.activeElement, modal);
    modal.innerHTML = `
      <div class="share-box h2h-box">
        <h2>${cfg.h2hPrompt} <span class="note">tap the one you rate higher</span></h2>
        ${pair ? `<div class="h2h-pair">${[a, b].map((k) => {
          const e = byKey.get(k);
          return `<button class="h2hpick" data-key="${k}">
            ${e.img ? `<img src="${e.h2h ?? e.img}" alt="">` : `<span class="noimg">${e.name.slice(0, 2).toUpperCase()}</span>`}
            <span class="h2hname">${e.name}</span>
            <span class="h2hsub" style="color:${e.color}">${e.sub}</span>
          </button>`;
        }).join("")}</div>
        <button class="h2hskip">can't choose — skip</button>`
        : `<p class="fineprint h2hdone">${cfg.tied && taken.length >= H2H_TIED_ROUNDS ? `That's ${H2H_TIED_ROUNDS} matchups. Apply keeps the new order.`
          : "Every matchup has been played. That order is as settled as it gets."}</p>`}
        <button class="h2hback"${taken.length ? "" : " disabled"}>undo last answer</button>
        <p class="h2hflash">${flash}</p>
        <div class="share-actions">
          <button class="chip" data-apply${rounds ? "" : " disabled"}>${rounds ? `Apply — ${rounds} matchup${rounds === 1 ? "" : "s"}` : "Apply"}</button>
          <button class="chip" data-cancel>Cancel</button>
        </div>
      </div>`;
    modal.querySelectorAll(".h2hpick").forEach((btn) =>
      btn.addEventListener("click", () => choose(btn.dataset.key)));
    modal.querySelector(".h2hback").addEventListener("click", () => {
      if (performance.now() - askedAt < 300) return; // a double tap takes back one answer: there is no redo
      ({ rating, seen, streak, faced, rounds, pair } = taken.pop());
      draw();
    });
    modal.querySelector(".h2hskip")?.addEventListener("click", () => {
      remember();
      faced.add(pairKey(a, b));
      pair = nextPair();
      draw();
    });
    modal.querySelector("[data-apply]").addEventListener("click", apply);
    modal.querySelector("[data-cancel]").addEventListener("click", close);
    // Redrawing replaces the buttons, which would drop keyboard focus to the page behind.
    ((kept && modal.querySelector(`${kept}:not([disabled])`))
      ?? modal.querySelector(".h2hpick, [data-apply]:not([disabled]), [data-cancel]")).focus();
  }

  function choose(winner) {
    // The next matchup lands under the finger: a double tap would rate a pair nobody has read.
    if (performance.now() - askedAt < 300) return;
    const loser = pair[0] === winner ? pair[1] : pair[0];
    remember();
    faced.add(pairKey(winner, loser));
    const rw = rating.get(winner), rl = rating.get(loser);
    if (cfg.tied) { // neighbours: the winner takes the higher of the two places
      rating.set(winner, Math.max(rw, rl));
      rating.set(loser, Math.min(rw, rl));
      return answered(winner);
    }
    // How surprising the result was: beating something well above you moves
    // the list; beating the entry just below you barely does.
    const surprise = 1 - 1 / (1 + 10 ** ((rl - rw) / 400));
    rating.set(loser, rl - h2hStep(seen.get(loser)) * surprise);
    // The tap is an assertion, not a data point: the winner ends up above
    // the loser, by a place at least. Elo alone would leave something you
    // just beat from thirty places down still ahead of you, which reads as
    // the answer having been ignored.
    rating.set(winner, Math.max(rw + h2hStep(seen.get(winner)) * surprise,
      rating.get(loser) + H2H_SEED_SPREAD));
    seen.set(winner, seen.get(winner) + 1);
    seen.set(loser, seen.get(loser) + 1);
    streak.set(winner, Math.max(1, (streak.get(winner) ?? 0) + 1));
    streak.set(loser, Math.min(-1, (streak.get(loser) ?? 0) - 1));
    answered(winner);
  }

  function answered(winner) {
    rounds++;
    const place = ranked().indexOf(winner) + 1;
    pair = nextPair();
    draw(`${byKey.get(winner).name} → #${place}`);
  }

  function apply() {
    if (cfg.apply) { close(); return cfg.apply(standing(), faced); }
    const snap = snapshotState();
    guesses[cfg.storeKey] = ranked();
    pushGuesses();
    offerUndo(snap);
    close();
    views[currentView]();
  }

  function close() {
    document.removeEventListener("keydown", onKey);
    watcher.destroy();
    modal.remove();
    opener?.focus(); // no-op after Apply: the view re-renders and the opener is gone
  }

  function onKey(e) {
    if (e.key === "Escape") { e.preventDefault(); return close(); } // or the browser closes the popup underneath too
    // Held Enter clicks whatever button the redraw focused: another pick, a skip, even Apply.
    if (e.repeat && e.key === "Enter") return e.preventDefault();
    if (!pair || e.repeat) return; // a held arrow is one pick
    if (e.key === "ArrowLeft") choose(pair[0]);
    if (e.key === "ArrowRight") choose(pair[1]);
  }

  document.addEventListener("keydown", onKey);
  const watcher = onBackPress(close, modal);
  pair = nextPair();
  draw();
}

// A group legend — the color key shared by the character tabs.
const groupLegend = (groups) =>
  `<span class="rosterkey">${Object.entries(groups)
    .map(([label, color]) => `<span style="--phase:${color}">${label}</span>`).join("")}</span>`;

const SPIDERMAN_MOVIES = [
  "Spider-Man", "Spider-Man 2", "Spider-Man 3",
  "The Amazing Spider-Man", "The Amazing Spider-Man 2",
  "Spider-Man: Homecoming", "Spider-Man: Into the Spider-Verse",
  "Spider-Man: Far From Home", "Spider-Man: No Way Home",
  "Spider-Man: Across the Spider-Verse", "Spider-Man: Brand New Day",
];
const SPIDER_ERAS = {
  "Spider-Man": ["Tobey Maguire", "#e05252"],
  "Spider-Man 2": ["Tobey Maguire", "#e05252"],
  "Spider-Man 3": ["Tobey Maguire", "#e05252"],
  "The Amazing Spider-Man": ["Andrew Garfield", "#ef9f43"],
  "The Amazing Spider-Man 2": ["Andrew Garfield", "#ef9f43"],
  "Spider-Man: Homecoming": ["Tom Holland", "#4a86e8"],
  "Spider-Man: Far From Home": ["Tom Holland", "#4a86e8"],
  "Spider-Man: No Way Home": ["Tom Holland", "#4a86e8"],
  "Spider-Man: Brand New Day": ["Tom Holland", "#4a86e8"],
  "Spider-Man: Into the Spider-Verse": ["Spider-Verse", "#a05ce8"],
  "Spider-Man: Across the Spider-Verse": ["Spider-Verse", "#a05ce8"],
};

function renderSpiderman() {
  renderRoster({
    storeKey: "__spiderman",
    h2hPrompt: "Better Spider-Man movie?",
    entries: SPIDERMAN_MOVIES.map((t) => {
      const [era, color] = SPIDER_ERAS[t];
      // List cells are 42 px wide (120 px thumb); h2h picks are <= 211 px wide (250 px thumb,
      // same URL as the detail modal); full covers stay for the share card.
      return { key: t, name: t, sub: era, color, img: COVERS[t], thumb: coverThumb(COVERS[t], 120), h2h: coverThumb(COVERS[t], 250) };
    }),
    heading: "Spider-Man, ranked",
    note: `all ${SPIDERMAN_MOVIES.length} movies, every era · drag to reorder`,
    cardTitle: "EVERY SPIDER-MAN MOVIE, RANKED",
    cardFile: "marvel-ranked-spiderman.png",
    cardLimit: 11,
    fineprint: "A multiverse-wide ranking — separate from the MCU list, no ratings, just order.",
  });
}

// Fox's X-Men films plus Deadpool & Wolverine, release order. Keys match
// MOVIES titles where one exists; "X-Men (2000)" keeps clear of the upcoming
// MCU "X-Men".
const XMEN_MOVIES = [
  ["X-Men (2000)", 2000, "Original trilogy"],
  ["X2: X-Men United", 2003, "Original trilogy"],
  ["X-Men: The Last Stand", 2006, "Original trilogy"],
  ["X-Men Origins: Wolverine", 2009, "Wolverine"],
  ["X-Men: First Class", 2011, "First Class era"],
  ["The Wolverine", 2013, "Wolverine"],
  ["X-Men: Days of Future Past", 2014, "First Class era"],
  ["Deadpool", 2016, "Deadpool"],
  ["X-Men: Apocalypse", 2016, "First Class era"],
  ["Logan", 2017, "Wolverine"],
  ["Deadpool 2", 2018, "Deadpool"],
  ["Dark Phoenix", 2019, "First Class era"],
  ["The New Mutants", 2020, "Spin-off"],
  ["Deadpool and Wolverine", 2024, "Deadpool"],
];
const XMEN_ERAS = {
  "Original trilogy": "#4a86e8", "First Class era": "#a05ce8",
  "Wolverine": "#ef9f43", "Deadpool": "#e05252", "Spin-off": "#3fb68b",
};

function renderXmen() {
  renderRoster({
    storeKey: "__xmen",
    pool: true,
    emptyHint: "Nothing ranked yet. Drag a film up here, or use head to head.",
    h2hPrompt: "Better X-Men movie?",
    entries: XMEN_MOVIES.map(([t, year, era]) => {
      // An MCU film keeps its board place visible, but it isn't an X-Men rank.
      const mcu = movies.findIndex((m) => m.title === t);
      return {
        key: t, name: t.replace(" (2000)", ""), color: XMEN_ERAS[era],
        sub: `${year} · ${era}${mcu >= 0 ? ` · MCU #${mcu + 1}` : ""}`,
        img: COVERS[t], thumb: coverThumb(COVERS[t], 120), h2h: coverThumb(COVERS[t], 250),
      };
    }),
    heading: "X-Men, ranked",
    note: `${XMEN_MOVIES.length} movies, Fox era + Deadpool &amp; Wolverine · drag to reorder`,
    cardTitle: "EVERY X-MEN MOVIE, RANKED",
    cardFile: "marvel-ranked-xmen.png",
    cardLimit: XMEN_MOVIES.length,
    fineprint: `Separate from the MCU list, no ratings, just order. ${groupLegend(XMEN_ERAS)}`,
  });
}

// 96 px copies for the 48 px roster cells; written by scripts/fetch-characters.mjs.
const characterThumb = (img) => img.replace("art/characters/", "art/characters/96/");

// The people, not the projects: every hero and every villain who has shown up
// on screen, ranked by hand. Portraits and rosters live in characters.js.
function characterEntries(roster, groups) {
  return roster.map((c) => ({
    key: c.name, name: c.name, sub: c.actor, color: groups[c.group] ?? "#8a8781", img: c.img,
    thumb: characterThumb(c.img),
  }));
}

function renderHeroes() {
  renderRoster({
    storeKey: "__heroes",
    h2hPrompt: "Better hero?",
    entries: characterEntries(HEROES, HERO_GROUPS),
    heading: "Heroes, ranked",
    note: `all ${HEROES.length} of them · drag to reorder`,
    cardTitle: "MY TOP 10 MARVEL HEROES",
    cardFile: "marvel-ranked-heroes.png",
    cardLimit: 10,
    portraits: true,
    fineprint: `Colors by corner of the universe: ${groupLegend(HERO_GROUPS)}`,
  });
}

function renderVillains() {
  renderRoster({
    storeKey: "__villains",
    h2hPrompt: "Better villain?",
    entries: characterEntries(VILLAINS, VILLAIN_GROUPS),
    heading: "Villains, ranked",
    note: `all ${VILLAINS.length} of them · drag to reorder`,
    cardTitle: "MY TOP 10 MARVEL VILLAINS",
    cardFile: "marvel-ranked-villains.png",
    cardLimit: 10,
    portraits: true,
    fineprint: `Colors by corner of the universe: ${groupLegend(VILLAIN_GROUPS)}`,
  });
}

// ---- Copy / paste: a whole board as text, to move it to another name or browser ----
// The text is a share code plus the guesses, without the name or date.
const ROSTERS = {
  __spiderman: () => SPIDERMAN_MOVIES, __xmen: () => XMEN_MOVIES.map(([t]) => t),
  __heroes: () => HEROES.map((c) => c.name), __villains: () => VILLAINS.map((c) => c.name),
};

// Untrusted guesses -> only titles and characters this site knows.
function knownGuesses(raw) {
  const out = {};
  for (const [k, v] of Object.entries(cleanGuesses(raw))) {
    if (Object.hasOwn(ROSTERS, k)) {
      const known = new Set(ROSTERS[k]());
      const order = Array.isArray(v) ? [...new Set(v)].filter((t) => known.has(t)) : [];
      if (order.length) out[k] = order;
    } else if (k === LEGACY_STORE) {
      out[k] = Object.fromEntries(Object.entries(v).filter(([t]) => LEGACY_META.has(t)));
    } else if (okRating(v) && (MOVIE_META.has(k) || ALL_SHOW_TITLES.has(k) || UPCOMING.includes(k))) out[k] = v;
  }
  return out;
}

const ownBoard = () => ({ movies: packOf(movies), shows: packOf(shows), guesses: knownGuesses(guesses) });
const boardIsEmpty = (b) => !boardCounts(b);

const boardText = (b) => toB64(JSON.stringify({
  v: 1, m: b.movies.map((e) => [e.t, e.r]), s: b.shows.map((e) => [e.t, e.r]), g: b.guesses,
}));

// Takes copied rankings or a share link (which has no guesses). Returns { movies, shows, guesses? } or null.
function parseBoardText(text) {
  const raw = decodeShare(text);
  if (!raw) return null;
  const board = cleanBoard({ movies: raw.m, shows: raw.s });
  if (raw.g !== undefined) board.guesses = knownGuesses(raw.g);
  return boardIsEmpty(board) ? null : board;
}

function boardCounts({ movies, shows, guesses = {} }) {
  const lists = Object.keys(ROSTERS).filter((k) => guesses[k]).length;
  const expected = Object.values(guesses).filter(okRating).length;
  const legacy = Object.values(guesses[LEGACY_STORE] ?? {}).filter((r) => r === null).length; // added, not ranked yet
  return [[movies.length, "movie"], [shows.length, "show"], [legacy, "added legacy season"], [lists, "character or franchise list"], [expected, "expected rating"]]
    .filter(([n]) => n).map(([n, what]) => `${n} ${what}${n === 1 ? "" : "s"}`).join(", ");
}

function pastePreview(got, mine) {
  const lost = got.guesses ? mine : { ...mine, guesses: {} };
  const n = lost.movies.length + lost.shows.length, counts = boardCounts(lost);
  return `Found ${boardCounts(got)}. ${!counts ? "Nothing is ranked here yet, so nothing is replaced."
    : `This will replace your ${n ? `${n} ranking${n === 1 ? "" : "s"} here (${counts})` : `${counts} here`}.`}`;
}

async function copyBoard() {
  const text = boardText(ownBoard());
  try { await navigator.clipboard.writeText(text); } catch { return openPasteBoard(text); }
  $("#board-msg").textContent = "Copied ✓ On the other device or browser, enter your name and paste this into Paste rankings.";
}

// A popup over the board; Escape, Back, Cancel and a tap outside close it.
function boardDialog(label, html) {
  const opener = document.activeElement;
  const modal = document.createElement("div");
  modal.className = "share-modal";
  asDialog(modal, label);
  modal.innerHTML = `<div class="share-box pastebox"><h3>${label}</h3>${html}</div>`;
  document.body.appendChild(modal);
  const close = () => { modal.remove(); watcher.destroy(); document.removeEventListener("keydown", onKey); opener?.focus(); };
  const watcher = onBackPress(close, modal);
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
  modal.querySelector("[data-close]").addEventListener("click", close);
  return { modal, close };
}

// Ranked titles go back to their pools in release order. Expected ratings, character and
// franchise lists and added legacy seasons stay.
function clearRankings(kind) {
  const snap = snapshotState();
  if (kind !== "shows") {
    movies.length = held.movies.length = 0;
    unrankedMovies = byRelease([...MOVIE_META.values()]);
  }
  if (kind !== "movies") {
    unwatchedShows = byRelease([...shows.map((s) => s.title), ...unwatchedShows].map(promotedShow));
    shows.length = held.shows.length = 0;
  }
  saveEdits();
  offerUndo(snap);
}

function openClearBoard() {
  const counts = { movies: movies.length, shows: shows.length, both: movies.length + shows.length };
  const { modal, close } = boardDialog("Clear rankings", `
    <div class="clearpick" role="group" aria-label="What to clear">
      ${[["movies", "Movies"], ["shows", "Shows"], ["both", "Both"]].map(([kind, label]) =>
        `<button class="cmpbtn" data-kind="${kind}" aria-pressed="false"${counts[kind] ? "" : " disabled"}>${label}</button>`).join("")}
    </div>
    <p class="fineprint" role="status">Pick what to clear.</p>
    <div class="share-actions">
      <button class="cmpbtn danger" data-clear disabled>Clear</button>
      <button class="cmpbtn" data-close>Cancel</button>
    </div>`);
  const go = modal.querySelector("[data-clear]");
  let kind = null;
  modal.querySelector(".clearpick").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-kind]");
    if (!btn) return;
    kind = btn.dataset.kind;
    modal.querySelectorAll("[data-kind]").forEach((b) => b.setAttribute("aria-pressed", b === btn));
    const n = counts[kind];
    modal.querySelector("[role=status]").textContent = `This will clear ${n} ranking${n === 1 ? "" : "s"}. Every title goes back to the unranked list; expected ratings and character lists stay.`;
    go.disabled = false;
    go.textContent = `Clear ${n} ranking${n === 1 ? "" : "s"}`;
  });
  go.addEventListener("click", () => {
    close();
    clearRankings(kind);
    views[currentView]();
    $("#board-paste")?.focus(); // the redraw replaced the button that opened this
  });
  modal.querySelector("[data-kind]:not([disabled])").focus();
}

// Paste dialog. With copyText it shows that text to copy by hand instead (the clipboard was refused).
function openPasteBoard(copyText) {
  const old = !copyText && account && !boardIsEmpty(oldGuestBoard());
  const { modal, close } = boardDialog(copyText ? "Copy my rankings" : "Paste rankings", `
    <textarea class="cmptext" rows="4" ${copyText ? "readonly" : `maxlength="${SHARE_MAX}" placeholder="paste the text from Copy my rankings"`}
      aria-label="Rankings text" spellcheck="false" autocapitalize="off"></textarea>
    ${old ? `<button class="cmpbtn" data-old>Use the rankings made here without a name</button>` : ""}
    <p class="fineprint" role="status">${copyText ? "This browser blocked the copy. Select all of this text and copy it." : ""}</p>
    <div class="share-actions">
      ${copyText ? "" : `<button class="cmpbtn" data-replace disabled>Use these rankings</button>`}
      <button class="cmpbtn" data-close>${copyText ? "Close" : "Cancel"}</button>
    </div>`);
  const box = modal.querySelector("textarea");
  box.focus();
  if (copyText) { box.value = copyText; box.select(); return; }
  const go = modal.querySelector("[data-replace]");
  let got = null;
  const read = () => {
    got = parseBoardText(box.value);
    const mine = ownBoard();
    go.disabled = !got;
    go.textContent = got && !boardIsEmpty(mine) ? "Replace my rankings" : "Use these rankings";
    modal.querySelector("[role=status]").textContent = got ? pastePreview(got, mine)
      : box.value.trim() ? "That isn't a copied Marvel Ranked ranking. Copy it again and paste all of it." : "";
  };
  box.addEventListener("input", read);
  if (old) modal.querySelector("[data-old]").addEventListener("click", () => { box.value = boardText(oldGuestBoard()); read(); });
  go.addEventListener("click", () => {
    close();
    replaceBoard(got);
    views[currentView]();
    $("#board-paste")?.focus(); // the redraw replaced the button that opened this
  });
}

// ---- Quick rank: one poster at a time, one tap each ----
const QUICK_ANSWERS = [["Loved it", 9], ["Liked it", 7], ["It was OK", 5], ["Not for me", 3], ["Haven't seen it", null]];
// Titles answered "Haven't seen it", one list per name like the boards. They stay unranked.
const UNSEEN_KEY = EDITS_KEY.replace("Edits.v2", "Unseen.v1");
function loadUnseen() {
  try {
    const raw = JSON.parse(store.getItem(UNSEEN_KEY));
    return new Set(Array.isArray(raw) ? raw : []);
  } catch { return new Set(); }
}
function saveUnseen(unseen) {
  try { store.setItem(UNSEEN_KEY, JSON.stringify([...unseen])); } catch { saveStatus("failed"); }
}

const quickList = (kind) => (kind === "movies" ? movies : shows);
const quickPool = (kind) => (kind === "shows" ? byRelease(unwatchedShows.map(promotedShow))
  : byRelease(unrankedMovies.map((t) => MOVIE_META.get(t))));

function quickAnswer(title, rating) {
  const unseen = loadUnseen();
  if (rating == null) unseen.add(title); else unseen.delete(title);
  saveUnseen(unseen);
  if (rating == null) return;
  moveTitle(title, { rating });
  saveEdits();
}

// The best-reviewed movies they said they haven't seen; shows have no IMDb rating here.
const watchNext = (n = 3) => quickPool("movies").filter((t) => loadUnseen().has(t) && IMDB[t])
  .sort((a, b) => IMDB[b].rating - IMDB[a].rating).slice(0, n);

const settledPairs = new Set(); // asked and applied since the page opened, so "Settle the order" moves on

const posterImg = (title, alt = "") => {
  const src = coverThumb(COVERS[title], 250);
  return src ? `<img src="${src}" alt="${alt}" class="${src.includes("logo") ? "contain" : ""}">`
    : `<span class="noimg">${title.replace(/[^A-Z]/g, "").slice(0, 2) || title[0]}</span>`;
};
const preloadPoster = (title) => { const src = coverThumb(COVERS[title], 250); if (src) new Image().src = src; };

function openQuickRank() {
  dismissUndo();
  const before = snapshotState(), unseenBefore = loadUnseen();
  const taken = []; // the board and the unseen list before each answer
  let kind = "movies", title = null, askedAt = 0; // title: the one being asked, null on the other screens
  const opener = document.activeElement;
  const modal = document.createElement("div");
  modal.className = "share-modal";
  asDialog(modal, "Quick rank");
  modal.innerHTML = `<div class="share-box qr-box"></div>`;
  document.body.appendChild(modal);
  const box = modal.querySelector(".qr-box");
  const $$ = (sel) => box.querySelector(sel);

  const offer = () => offerUndo(before, () => { saveUnseen(unseenBefore); close(); });
  function close() {
    if (!modal.isConnected) return;
    modal.remove();
    watcher.destroy();
    document.removeEventListener("keydown", onKey);
    if (title && taken.length) offer(); // left halfway: the same as Done
    if (taken.length) views[currentView]();
    (opener?.isConnected ? opener : $("#quick-rank"))?.focus({ preventScroll: true });
  }

  const left = () => { const unseen = loadUnseen(); return quickPool(kind).filter((t) => !unseen.has(t)); };

  function drawKinds() {
    const row = (k, label) => {
      kind = k;
      const n = left().length;
      return `<button class="cmpbtn" data-kind="${k}">${label}<span>${n ? `${n} to rank` : quickPool(k).length ? "all asked" : "all ranked"}</span></button>`;
    };
    askedAt = performance.now();
    box.innerHTML = `<h3>Quick rank</h3>
      <p class="fineprint">One poster at a time, one tap each. ${account ? "It saves as you go, so stop" : "Stop"} whenever you like.</p>
      ${row("movies", "Movies")}${row("shows", "Shows")}
      <button class="cmpbtn" data-close>Cancel</button>`;
    $$("[data-kind]").focus();
  }

  function start() {
    title = null;
    if (!left().length) return drawEnd();
    box.innerHTML = `<div class="qr-top"><button class="cmpbtn small" data-back>Back</button><span class="qr-count"></span><button class="cmpbtn small" data-done>Done</button></div>
      <div class="qr-poster"></div>
      <p class="qr-title" role="status"></p>
      <div class="qr-rate" role="group" aria-label="What did you think of it?">${QUICK_ANSWERS.map(([label, r], i) => {
        const c = RATING_COLORS[r];
        return `<button class="opt" data-answer="${i}"${c ? ` style="background:${c.bg};color:${c.ink}"` : ""}>${label}</button>`;
      }).join("")}</div>`;
    ask();
    $$("[data-answer]").focus();
  }

  // Only the poster and its title change, so the buttons keep focus and stay under the finger.
  function ask() {
    const queue = left();
    if (!queue.length) return finish();
    askedAt = performance.now();
    title = queue[0];
    const all = quickList(kind).length + quickPool(kind).length;
    const year = (kind === "movies" ? MOVIE_META.get(title) : promotedShow(title)).year;
    $$(".qr-count").textContent = `${all - queue.length + 1} of ${all}`;
    $$(".qr-poster").innerHTML = posterImg(title);
    $$(".qr-title").innerHTML = `${title}${year ? ` <span>${year}</span>` : ""}`;
    const back = $$("[data-back]");
    if (!taken.length && back === document.activeElement) $$("[data-answer]").focus();
    back.disabled = !taken.length;
    if (queue[1]) preloadPoster(queue[1]);
  }

  function answer(i) {
    taken.push({ snap: snapshotState(), unseen: loadUnseen() });
    quickAnswer(title, QUICK_ANSWERS[i][1]);
    ask();
  }

  function finish() {
    title = null;
    if (taken.length) offer();
    drawEnd();
  }

  function drawEnd(msg = "") {
    askedAt = performance.now();
    const list = byRank(quickList(kind)), pool = quickPool(kind), unseen = loadUnseen();
    const skipped = pool.filter((t) => unseen.has(t)).length;
    const what = (n) => `${n} ${kind === "movies" ? "movie" : "show"}${n === 1 ? "" : "s"}`;
    const next = kind === "movies" ? watchNext() : [];
    const tied = tiedPair(list.map((i) => i.title), new Map(list.map((i) => [i.title, i.rating])), settledPairs);
    box.innerHTML = `<h3>${!pool.length ? "Everything is ranked" : list.length ? `${what(list.length)} ranked` : "Nothing ranked yet"}</h3>
      ${list.length ? `<ol class="qr-top5" aria-label="Your top ${Math.min(5, list.length)}">${list.slice(0, 5).map((i) =>
        `<li>${posterImg(i.title, i.title)}<b>${i.rank}</b></li>`).join("")}</ol>` : ""}
      ${next.length ? `<p class="fineprint">Worth watching next, by IMDb rating</p>
        <ol class="qr-top5 qr-next" aria-label="Worth watching next">${next.map((t) =>
          `<li>${posterImg(t)}<b>${IMDB[t].rating.toFixed(1)}</b><span>${t}</span></li>`).join("")}</ol>` : ""}
      ${tied ? `<button class="cmpbtn primary" data-settle>Settle the order</button>
        <p class="fineprint">A few "which is better?" matchups between ones you rated the same.</p>` : ""}
      ${list.length ? `<button class="cmpbtn" data-card>Top 10 card</button>` : ""}
      ${quizList(ownBoard()) ? `<button class="cmpbtn" data-quiz>Quiz a friend</button>` : ""}
      ${skipped ? `<button class="cmpbtn" data-again>Ask me again about the ${what(skipped)} I hadn't seen</button>` : ""}
      <p class="fineprint" role="status">${msg}</p>
      <textarea class="cmptext" readonly rows="2" aria-label="Your quiz link" hidden></textarea>
      <button class="cmpbtn" data-close>Close</button>`;
    $$("button").focus();
  }

  function settle() {
    dismissUndo(); // it would roll back the board under the matchups
    const list = quickList(kind), byTitle = new Map(list.map((i) => [i.title, i]));
    const phase = (i) => (i.phase == null ? "" : `Phase ${i.phase}`);
    openHeadToHead({
      h2hPrompt: "Which is better?", faced: settledPairs, tied: new Map(list.map((i) => [i.title, i.rating])),
      entries: list.map((i) => ({ key: i.title, name: i.title, sub: phase(i), color: PHASE_COLORS[i.phase] ?? "inherit", img: coverThumb(COVERS[i.title], 250) })),
      apply(order, faced) {
        const snap = snapshotState(), asked = [...faced].filter((k) => !settledPairs.has(k));
        asked.forEach((k) => settledPairs.add(k));
        list.splice(0, list.length, ...order.map((t, k) => ({ ...byTitle.get(t), rank: k + 1 })));
        saveEdits();
        offerUndo(snap, () => { asked.forEach((k) => settledPairs.delete(k)); close(); });
        views[currentView]();
        drawEnd("Order saved. Your ratings are the same.");
      },
    }, byRank(list).map((i) => i.title));
  }

  box.addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    // The next poster lands under the finger: a double tap answers once.
    if (!btn || performance.now() - askedAt < 300) return;
    const d = btn.dataset;
    if ("close" in d) close();
    else if (d.kind) { kind = d.kind; start(); }
    else if (d.answer) answer(Number(d.answer));
    else if ("back" in d) {
      const last = taken.pop();
      restoreState(last.snap);
      saveUnseen(last.unseen);
      saveEdits();
      if (!taken.length) views[currentView](); // close() redraws only after an answer
      ask();
    } else if ("done" in d) taken.length || quickList(kind).length ? finish() : close();
    else if ("again" in d) {
      const pool = new Set(quickPool(kind));
      dismissUndo();
      saveUnseen(new Set([...loadUnseen()].filter((t) => !pool.has(t))));
      start();
    } else if ("settle" in d) settle();
    else if ("card" in d) openTopCard(kind);
    else if ("quiz" in d) {
      const copied = await copyText(boardLink("quiz", ownBoard()), $$("textarea"));
      if (modal.isConnected && $$("[data-quiz]")) $$("[role=status]").textContent = `${copied ? "Quiz link copied." : "Copy the link below."} Send it to a friend: ten questions about your list.`;
    }
  });
  function onKey(e) {
    if (document.querySelectorAll(".share-modal").length > 1) return; // the card or the matchups on top take the keys
    if (e.key === "Escape") return close();
    if (e.repeat && e.key === "Enter") return e.preventDefault(); // a held Enter is one answer
    if (title && /^[1-5]$/.test(e.key) && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && performance.now() - askedAt >= 300) answer(Number(e.key) - 1);
  }
  document.addEventListener("keydown", onKey);
  const watcher = onBackPress(close, modal);
  drawKinds();
}

// ---- "How well do you know me?": ten questions about someone's list ----
// Nothing here writes a board or the friends list: only the best scores are saved.
const QUIZ_ROUNDS = 10, QUIZ_GAP = 3;
const QUIZ_BEST_KEY = "marvelRankedQuizBest.v1";

// Pairs of places to ask about in a list of n: far apart first (12 places or more on a long
// list), closing in on QUIZ_GAP. Never the same two twice; titles repeat as little as they can.
function quizPairs(n, random = Math.random) {
  const all = [], out = [], used = Array(n).fill(0);
  for (let a = 0; a < n; a++) for (let b = a + QUIZ_GAP; b < n; b++) all.push([a, b]);
  const widest = Math.min(n - 1, Math.max(12, Math.floor(n / 2)));
  while (out.length < QUIZ_ROUNDS && all.length) {
    const want = Math.round(widest - ((widest - QUIZ_GAP) * out.length) / (QUIZ_ROUNDS - 1));
    const costs = all.map(([a, b]) => Math.abs(b - a - want) + 2 * (used[a] + used[b]) + random());
    const [pair] = all.splice(costs.indexOf(Math.min(...costs)), 1);
    pair.forEach((i) => used[i]++);
    out.push(pair);
  }
  return out.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]));
}

function quizBests() {
  try {
    const raw = JSON.parse(store.getItem(QUIZ_BEST_KEY));
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  } catch { return {}; }
}
function quizBest(name) {
  const all = quizBests(), key = name.toLowerCase();
  const b = Object.hasOwn(all, key) ? all[key] : null;
  return Number.isInteger(b?.right) && Number.isInteger(b?.of) && b.right <= b.of && b.of <= QUIZ_ROUNDS ? b : null;
}
function saveQuizBest(name, right, of) {
  const old = quizBest(name);
  if (old && old.right / old.of >= right / of) return;
  try { store.setItem(QUIZ_BEST_KEY, JSON.stringify({ ...quizBests(), [name.toLowerCase()]: { right, of } })); } catch {} // a lost best score is no reason to stop
}

const HENRY_BOARD = () => ({ ...cleanBoard(HENRY), name: "Henry" });

// who: { name, movies, shows } as Compare has them, or null for a link that doesn't read.
function openQuiz(who) {
  const opener = document.activeElement;
  const modal = document.createElement("div");
  modal.className = "share-modal quiz-modal";
  modal.innerHTML = `<div class="share-box qr-box"></div>`;
  document.body.appendChild(modal);
  const box = modal.querySelector(".qr-box");
  const $$ = (sel) => box.querySelector(sel);
  let name, list, pairs = [], round = 0, right = 0, missed = [], flipped = false, answered = false, askedAt = 0, timer = null;

  function close() {
    clearTimeout(timer);
    modal.remove();
    watcher.destroy();
    document.removeEventListener("keydown", onKey);
    if (location.hash.startsWith("#quiz=")) history.replaceState(null, "", location.pathname + location.search);
    opener?.focus();
  }

  function meet(person) {
    list = person && quizList(person);
    name = person?.name || "your friend";
    asDialog(modal, list ? `How well do you know ${name}?` : "Quiz link");
    if (!list) {
      box.innerHTML = `<h3>${person ? "That list is too short for a quiz" : "This quiz link doesn't work"}</h3>
        <p class="fineprint">${person ? `It takes ${QUIZ_MIN} ranked movies or shows.` : "Part of it may have been lost on the way. Ask for the link again."}</p>
        <button class="cmpbtn primary" data-henry>Play Henry's quiz</button>
        <button class="cmpbtn" data-close>Close</button>`;
    } else {
      const best = quizBest(name), n = quizPairs(list.length).length;
      box.innerHTML = `<h3>How well do you know ${esc(name)}?</h3>
        <p class="fineprint">${n} questions about ${esc(name)}'s ${list.length} ranked ${list === person.shows ? "shows" : "movies"}. Which one is higher on the list?${best ? ` Your best: ${best.right} of ${best.of}.` : ""}</p>
        <button class="cmpbtn primary" data-play>Start</button>
        <button class="cmpbtn" data-close>Close</button>`;
    }
    askedAt = 0;
    $$("button").focus();
  }

  const titles = () => { const p = pairs[round].map((i) => list[i].t); return flipped ? p.reverse() : p; };
  function ask() {
    answered = false;
    flipped = Math.random() < 0.5;
    askedAt = performance.now();
    box.innerHTML = `<div class="qr-top"><span class="qr-count">${round + 1} of ${pairs.length}</span><button class="cmpbtn small" data-close>Close</button></div>
      <h3>Which one does ${esc(name)} rank higher?</h3>
      <div class="h2h-pair">${titles().map((t, i) => `<button class="h2hpick" data-pick="${i}">${posterImg(t)}<span class="h2hname">${t}</span></button>`).join("")}</div>
      <p class="qr-title" role="status"></p>
      <button class="cmpbtn" data-next>Next</button>`;
    $$("[data-pick]").focus();
    if (pairs[round + 1]) pairs[round + 1].forEach((i) => preloadPoster(list[i].t));
  }

  function pick(i) {
    if (answered) return;
    answered = true;
    const [a, b] = pairs[round], ok = flipped ? i === 1 : i === 0;
    if (ok) right++; else missed.push([a, b]);
    box.querySelectorAll("[data-pick]").forEach((btn, k) => {
      const at = k === (flipped ? 1 : 0) ? a : b;
      btn.classList.add(at === a ? "higher" : "lower");
      btn.insertAdjacentHTML("beforeend", `<b class="quiz-rank">#${at + 1}</b>`);
    });
    $$("[role=status]").textContent = `${ok ? "Right" : "No"}: #${a + 1} and #${b + 1}.`;
    $$("[data-next]").classList.add("on");
    $$("[data-next]").focus();
    timer = setTimeout(next, ok ? 1800 : 3000);
  }

  function next() {
    clearTimeout(timer);
    round++;
    if (round < pairs.length) return ask();
    saveQuizBest(name, right, pairs.length);
    const share = right / pairs.length, best = quizBest(name);
    box.innerHTML = `<h3>${right} of ${pairs.length}. ${share >= 0.8 ? `You know ${esc(name)}'s taste.` : share >= 0.5 ? `You know some of ${esc(name)}'s taste.` : `${esc(name[0].toUpperCase() + name.slice(1))} surprised you.`}</h3>
      ${best && best.right / best.of > share ? `<p class="fineprint">Your best: ${best.right} of ${best.of}.</p>` : ""}
      ${missed.length ? `<p class="fineprint">The ones you missed:</p><ul class="quiz-missed">${missed.map(([a, b]) =>
        `<li>${list[a].t} <b>#${a + 1}</b> is above ${list[b].t} <b>#${b + 1}</b></li>`).join("")}</ul>` : ""}
      <button class="cmpbtn primary" data-play>Play again</button>
      <button class="cmpbtn" data-result>Copy my result</button>
      <p class="fineprint" role="status">Only you can see this. Send ${esc(name)} your score.</p>
      <textarea class="cmptext" readonly rows="2" aria-label="Your result" hidden></textarea>
      <button class="cmpbtn" data-mine>Make your own</button>
      <button class="cmpbtn" data-close>Close</button>`;
    askedAt = performance.now();
    $$("button").focus();
  }

  box.addEventListener("click", async (e) => {
    const btn = e.target.closest("button");
    if (!btn || performance.now() - askedAt < 300) return; // the second half of a double tap
    const d = btn.dataset;
    if ("close" in d) close();
    else if (d.pick) pick(Number(d.pick));
    else if ("next" in d) next();
    else if ("henry" in d) meet(HENRY_BOARD());
    else if ("play" in d) {
      pairs = quizPairs(list.length);
      round = right = 0;
      missed = [];
      ask();
    } else if ("mine" in d) {
      close();
      if (currentView !== "rankings") $('nav.tabs button[data-view="rankings"]').click();
      if (!signedOut()) openQuickRank();
    } else if ("result" in d) {
      const copied = await copyText(`I got ${right} of ${pairs.length} on "How well do you know ${name}?" ${location.origin}${location.pathname}`, $$("textarea"));
      if (modal.isConnected && $$("[data-result]")) $$("[role=status]").textContent = `${copied ? "Copied." : "Copy the line below."} Send ${name} your score.`;
    }
  });
  function onKey(e) {
    if (e.key === "Escape") return close();
    if (e.repeat && e.key === "Enter") e.preventDefault();
  }
  document.addEventListener("keydown", onKey);
  const watcher = onBackPress(close, modal);
  meet(who);
}

// ---- Compare: two boards side by side, read-only ----
// Other boards come from the other names signed in on this browser, Henry's
// published list (HENRY), or snapshots pasted in from a share link. Nothing
// in this section writes a board: the only store writes are saveFriend and
// removeFriend, and they touch FRIENDS_KEY alone (tests/compare.test.mjs).
const FRIENDS_KEY = "marvelRankedFriends.v1";
const SHARE_MAX = 20000; // chars of pasted text; a full board's link is ~5k
const LIST_MAX = 300; // entries per list read from outside; the site has ~100 titles
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const packOf = (xs) => byRank(xs).map((i) => ({ t: i.title, r: i.rating }));

// Untrusted board -> known titles with 0-10 ratings, in order, first copy wins.
function cleanBoard(raw) {
  const list = (xs, known) => {
    const seen = new Set();
    return (Array.isArray(xs) ? xs.slice(0, LIST_MAX) : []).flatMap((e) => {
      const [t, r] = Array.isArray(e) ? e : [e?.t, e?.r];
      if (typeof t !== "string" || !known.has(t) || !okRating(r) || seen.has(t)) return [];
      seen.add(t);
      return [{ t, r }];
    });
  };
  return { movies: list(raw?.movies, MOVIE_META), shows: list(raw?.shows, ALL_SHOW_TITLES) };
}

const toB64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64 = (s) => new TextDecoder().decode(
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

// Only movie and show rankings travel; guesses and roster orders stay home.
function shareCode(name, board, date) {
  return toB64(JSON.stringify({
    v: 1, n: name, d: date, m: board.movies.map((e) => [e.t, e.r]), s: board.shows.map((e) => [e.t, e.r]),
  }));
}

// kind "add" opens on Compare, "quiz" starts the quiz.
const boardLink = (kind, board) => `${location.origin}${location.pathname}#${kind}=${shareCode(account ?? "", board, new Date().toLocaleDateString("en-CA"))}`;

// A browser that refuses the clipboard gets the text selected in `box`, to copy by hand.
async function copyText(text, box) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  box.value = text;
  box.hidden = false;
  box.select();
  return false;
}

// The longer of someone's two lists, or null when neither is long enough to ask about.
const QUIZ_MIN = 8;
const quizList = ({ movies, shows }) => {
  const list = shows.length > movies.length ? shows : movies;
  return list.length >= QUIZ_MIN ? list : null;
};

// Pasted text is untrusted: a share link or a bare code, size-capped and
// shape-checked. Returns the raw payload or null; its lists still need cleaning.
function decodeShare(text) {
  text = String(text ?? "").trim();
  if (!text || text.length > SHARE_MAX) return null;
  const code = text.match(/(?:^|[#?&])(?:add|quiz)=([A-Za-z0-9_-]+)/)?.[1] ?? text;
  if (!/^[A-Za-z0-9_-]+$/.test(code)) return null;
  let raw;
  try { raw = JSON.parse(fromB64(code)); } catch { return null; }
  return raw && typeof raw === "object" && raw.v === 1 ? raw : null;
}

// Returns { name, date, movies, shows } or null.
function parseShareCode(text) {
  const raw = decodeShare(text);
  if (!raw) return null;
  const board = cleanBoard({ movies: raw.m, shows: raw.s });
  if (!board.movies.length && !board.shows.length) return null;
  const name = typeof raw.n === "string" && VALID_USER.test(raw.n.trim()) ? raw.n.trim() : "";
  return { name, date: DATE_RE.test(raw.d) ? raw.d : null, ...board };
}

function loadFriends(store) {
  let raw = null;
  try { raw = JSON.parse(store.getItem(FRIENDS_KEY)); } catch {}
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const f of Object.values(raw)) {
    if (typeof f?.name !== "string" || !VALID_USER.test(f.name)) continue;
    out[f.name.toLowerCase()] = { name: f.name, date: DATE_RE.test(f.date) ? f.date : null, ...cleanBoard(f) };
  }
  return out;
}
// A snapshot with the same name (any case) replaces the older one: that's the refresh.
function saveFriend(store, snap) {
  const all = loadFriends(store);
  all[snap.name.toLowerCase()] = { name: snap.name, date: snap.date, movies: snap.movies, shows: snap.shows };
  store.setItem(FRIENDS_KEY, JSON.stringify(all));
}
function removeFriend(store, name) {
  const all = loadFriends(store);
  delete all[name.toLowerCase()];
  store.setItem(FRIENDS_KEY, JSON.stringify(all));
}

// A removed or replaced list can only come back from the friend's old link, so Undo covers it.
function changeFriend(name, change) {
  const old = loadFriends(store)[name.toLowerCase()];
  change();
  if (old) offerUndo(snapshotState(), () => {
    saveFriend(store, old);
    if (currentView === "compare") renderCompare();
  });
}

const storeKeys = (store) => Array.from({ length: store.length ?? 0 }, (_, i) => store.key(i));

// Everyone this browser can compare. `mine` is the live board of whoever is
// signed in (or the signed-out board); every other entry is a read-only copy.
function comparePeople(store, me, mine) {
  const meKey = me?.trim().toLowerCase() ?? null;
  const people = [{ id: "me", label: me ? `${me} (you)` : "You (not saved)", short: me ?? "You", board: mine }];
  const prefix = boardKeys("x")[0].slice(0, -1); // "marvelRankedEdits.v2:"
  for (const k of storeKeys(store).filter((k) => k?.startsWith(prefix)).sort()) {
    const name = k.slice(prefix.length);
    if (name === meKey || !VALID_USER.test(name)) continue;
    let raw = null;
    try { raw = JSON.parse(store.getItem(k)); } catch {}
    people.push({ id: `local:${name}`, label: `${name} (this browser)`, short: name, board: cleanBoard(raw) });
  }
  if (meKey && meKey !== "henry") // signed out, only lists from a link show
    people.push({ id: "henry", label: "Henry (published list)", short: "Henry", board: cleanBoard(HENRY) });
  for (const [key, f] of Object.entries(loadFriends(store)).sort())
    people.push({ id: `friend:${key}`, label: `${f.name} (shared${f.date ? ` ${f.date}` : ""})`, short: f.name, board: f, friend: f.name });
  return people;
}

// Every title either side ranked: A's order first, then titles only B ranked in B's order.
// gap > 0 means B has it that many places lower than A does.
function compareRows(a, b) {
  const pos = (xs) => new Map(xs.map((e, i) => [e.t, { rank: i + 1, r: e.r }]));
  const pa = pos(a), pb = pos(b);
  // Gaps count places among the titles both ranked: against a friend's ten films, a list
  // of forty in the very same order would read as 20 or 30 apart all the way down.
  const place = (xs, other) => new Map(xs.filter((e) => other.has(e.t)).map((e, i) => [e.t, i]));
  const sa = place(a, pb), sb = place(b, pa);
  return [...a.map((e) => e.t), ...b.filter((e) => !pa.has(e.t)).map((e) => e.t)].map((t) => {
    const x = pa.get(t) ?? null, y = pb.get(t) ?? null;
    return { t, a: x, b: y, gap: x && y ? sb.get(t) - sa.get(t) : null };
  });
}

const FAR_GAP = 10;
const MATCH_MIN = 5; // fewer shared titles say too little about anyone's taste
function compareSummary(rows) {
  const both = rows.filter((r) => r.gap != null);
  // Of every two titles both ranked, how often both put the same one higher (50 = coin flip).
  const pairs = both.flatMap((x, i) => both.slice(i + 1).map((y) => (x.a.rank < y.a.rank) === (x.b.rank < y.b.rank)));
  return {
    match: both.length >= MATCH_MIN ? Math.round((pairs.filter(Boolean).length / pairs.length) * 100) : null,
    shared: both.length,
    avgGap: both.length ? avg(both.map((r) => Math.abs(r.gap))) : null,
    far: both.filter((r) => Math.abs(r.gap) >= FAR_GAP).length,
    splits: [...both].sort((x, y) => Math.abs(y.gap) - Math.abs(x.gap)).filter((r) => r.gap).slice(0, 3),
    onlyA: rows.filter((r) => r.a && !r.b).length,
    onlyB: rows.filter((r) => !r.a && r.b).length,
  };
}

const compareState = { a: "me", b: null, kind: "movies", pending: null, msg: "" };

function cmpCell(side) {
  if (!side) return `<span class="cmprank">–</span><span class="cell none">–</span>`;
  const c = ratingColor(side.r);
  return `<span class="cmprank">${side.rank}</span><span class="cell" style="background:${c.bg};color:${c.ink}">${side.r}</span>`;
}

function cmpRow(r, A, B) {
  const far = r.gap != null && Math.abs(r.gap) >= FAR_GAP;
  const gapText = r.gap == null ? (r.a ? `${B} hasn't ranked it` : `${A} hasn't ranked it`)
    : r.gap === 0 ? "same place" : `${B} has it ${Math.abs(r.gap)} place${Math.abs(r.gap) === 1 ? "" : "s"} ${r.gap > 0 ? "lower" : "higher"}`;
  const gap = r.gap == null ? `<span class="cmpgap none">–</span>`
    : r.gap === 0 ? `<span class="cmpgap">=</span>`
    : `<span class="cmpgap ${r.gap > 0 ? "down" : "up"}">${r.gap > 0 ? "▼" : "▲"}${Math.abs(r.gap)}</span>`;
  return `<div class="cmprow${far ? " far" : ""}" title="${esc(`${r.t} — ${gapText}`)}">
    ${cmpCell(r.a)}<span class="title">${esc(r.t)}</span>${cmpCell(r.b)}${gap}
  </div>`;
}

function renderCompare() {
  const mine = { movies: packOf(movies), shows: packOf(shows) };
  const people = comparePeople(store, account, mine);
  const find = (id) => people.find((p) => p.id === id);
  if (!find(compareState.a)) compareState.a = "me";
  if (!find(compareState.b) || compareState.b === compareState.a)
    compareState.b = people.find((p) => p.id !== compareState.a)?.id ?? null;
  const A = find(compareState.a), B = find(compareState.b);
  const pick = (side, cur) => `<select data-side="${side}" aria-label="${side === "a" ? "First" : "Second"} board">
    ${people.map((p) => `<option value="${esc(p.id)}"${p.id === cur ? " selected" : ""}>${esc(p.label)}</option>`).join("")}</select>`;

  let body = `<p class="fineprint">Nobody else to compare with yet. Add someone's ranking below.</p>`;
  if (B) {
    const rows = compareRows(A.board[compareState.kind], B.board[compareState.kind]);
    const s = compareSummary(rows);
    const nameA = esc(A.short), nameB = esc(B.short);
    const top3 = (p) => p.board[compareState.kind].slice(0, 3).map((e) => esc(e.t)).join(", ") || "nothing yet";
    const summary = s.shared
      ? `${s.shared} ranked by both · average gap ${fmt(s.avgGap)} place${s.avgGap === 1 ? "" : "s"} · ${s.far} ${FAR_GAP}+ apart`
      : "No titles ranked by both yet";
    body = `${s.match == null ? "" : `<p class="cmpmatch"><b>${s.match}% taste match</b> Pick any two of these: that's how often both boards put the same one higher.</p>`}
      <p class="cmpsum">${summary}${s.onlyA || s.onlyB ? ` · only ${nameA}: ${s.onlyA} · only ${nameB}: ${s.onlyB}` : ""}</p>
      <p class="cmpsum">Top 3 · ${nameA}: ${top3(A)} · ${nameB}: ${top3(B)}</p>
      ${s.splits.length ? `<p class="cmpsum">Biggest splits · ${s.splits.map((r) => `${esc(r.t)} (#${r.a.rank} vs #${r.b.rank})`).join(" · ")}</p>` : ""}
      <div class="cmprow cmphead"><span class="cmpname">${nameA}</span><span class="title"></span><span class="cmpname">${nameB}</span><span class="cmpgap">Gap</span></div>
      ${rows.length ? rows.map((r) => cmpRow(r, A.short, B.short)).join("") : `<p class="fineprint">Neither has ranked any ${compareState.kind} yet.</p>`}
      <p class="fineprint">Sorted by ${A.short === "You" ? "your" : `${nameA}'s`} ranking; titles only ${B.short === "You" ? "you" : nameB} ranked follow. Gaps count only titles both ranked; highlighted rows are ${FAR_GAP}+ places apart.
        Read-only: only your own board changes, on the Rankings tab.</p>`;
  }

  const friends = people.filter((p) => p.friend);
  const canShare = mine.movies.length || mine.shows.length;
  const canAdopt = account && nothingToLose();
  const p = compareState.pending;
  $("#view").innerHTML = `
    ${!B && signedOut() ? gatePanel() : `<div class="panel cmppanel">
      <h2>Compare <span class="note">two boards side by side</span></h2>
      ${!B ? "" : `<div class="cmppick">${pick("a", compareState.a)}<span class="vs">vs</span>${pick("b", compareState.b)}</div>
      <div class="cmppick">${[A, B].filter((p) => p && p.id !== "me" && quizList(p.board)).map((p) =>
        `<button class="cmpbtn primary" data-quiz="${esc(p.id)}">Quiz: how well do you know ${esc(p.short)}?</button>`).join("")}</div>
      <div class="vsswitch"><span class="seg">${["movies", "shows"].map((k) =>
        `<button class="segbtn${k === compareState.kind ? " active" : ""}" data-kind="${k}" aria-pressed="${k === compareState.kind}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</span></div>`}
      ${body}
    </div>`}
    <div class="grid-2 section-gap cmpshare">
      <div class="panel">
        <h2>Share my ranking</h2>
        ${canShare ? `<p class="fineprint">A link with your movie and show rankings as they are right now. Whoever opens it can add it to their Compare tab; it doesn't update itself. New phone or browser? Open it there, enter your name and tap "It's mine".</p>
          <button class="cmpbtn" id="cmp-copy">Copy share link</button>
          ${quizList(mine) ? `<button class="cmpbtn" id="cmp-quiz">Copy a quiz about my list</button>` : ""}
          <textarea id="cmp-link" class="cmptext" readonly rows="2" aria-label="Your share link" hidden></textarea>`
        : `<p class="fineprint">Rank something on the Rankings tab first${account ? "" : " (enter your name first so it's saved)"}.</p>`}
      </div>
      <div class="panel">
        <h2>Add someone's ranking</h2>
        ${p?.shared ? `<p class="fineprint">Someone shared their ranking with you. Check the name and add it${canAdopt ? `, or tap "It's mine" if it's your own` : account ? "" : ". If it's your own, enter your name first"}.</p>` : ""}
        <textarea id="cmp-paste" class="cmptext" rows="2" maxlength="${SHARE_MAX}" placeholder="paste a share link or code"
          aria-label="Share link or code">${esc(p?.text ?? "")}</textarea>
        <div class="cmpadd">
          <input id="cmp-name" maxlength="24" placeholder="name" aria-label="Name for this ranking" spellcheck="false" value="${esc(p?.name ?? "")}">
          <button class="cmpbtn" id="cmp-add">Add</button>
        </div>
        ${canAdopt ? `<button class="cmpbtn" id="cmp-mine">It's mine: use it as my board here</button>` : ""}
        <p class="fineprint" id="cmp-msg" role="status">${esc(compareState.msg)}</p>
        ${friends.length ? `<ul class="cmpfriends">${friends.map((f) => `<li><span>${esc(f.label)}</span>
          <button class="cmpbtn small" data-remove="${esc(f.friend)}" aria-label="Remove ${esc(f.label)}">Remove</button></li>`).join("")}</ul>` : ""}
        <p class="fineprint">${account ? "Saved in this browser as a read-only snapshot." : "Without a name, it's gone when you reload or leave."} Paste a newer link with the same name to refresh it.</p>
      </div>
    </div>`;
  compareState.msg = "";

  const view = $("#view");
  view.querySelectorAll("select[data-side]").forEach((sel) => sel.addEventListener("change", () => {
    compareState[sel.dataset.side] = sel.value;
    if (compareState.a === compareState.b) compareState[sel.dataset.side === "a" ? "b" : "a"] = null;
    renderCompare();
  }));
  view.querySelectorAll("[data-kind]").forEach((btn) =>
    btn.addEventListener("click", () => { compareState.kind = btn.dataset.kind; renderCompare(); }));
  view.querySelectorAll("[data-remove]").forEach((btn) => btn.addEventListener("click", () => {
    changeFriend(btn.dataset.remove, () => removeFriend(store, btn.dataset.remove));
    compareState.msg = `Removed ${btn.dataset.remove}'s snapshot.`;
    renderCompare();
  }));
  view.querySelectorAll("[data-quiz]").forEach((btn) => btn.addEventListener("click", () => {
    const p = find(btn.dataset.quiz);
    openQuiz({ movies: p.board.movies, shows: p.board.shows, name: p.short });
  }));
  for (const [id, kind] of [["#cmp-copy", "add"], ["#cmp-quiz", "quiz"]]) $(id)?.addEventListener("click", async () => {
    $("#cmp-link").value = boardLink(kind, mine);
    $("#cmp-link").hidden = false;
    $(id).textContent = await copyText($("#cmp-link").value, $("#cmp-link")) ? "Copied ✓" : "Copy the link below";
  });
  const paste = $("#cmp-paste"), nameIn = $("#cmp-name");
  // Re-renders (a select, Movies/Shows) rebuild the form from pending, so edits go there too.
  const keep = () => { compareState.pending = { ...compareState.pending, text: paste.value, name: nameIn.value }; };
  paste.addEventListener("input", () => {
    const got = parseShareCode(paste.value);
    if (got?.name && !nameIn.value.trim()) nameIn.value = got.name;
    keep();
  });
  nameIn.addEventListener("input", keep);
  $("#cmp-mine")?.addEventListener("click", () => {
    const got = parseShareCode(paste.value);
    if (!got) { $("#cmp-msg").textContent = "Paste your share link first."; return; }
    if (!adoptBoard(got)) return;
    compareState.pending = null;
    document.querySelector('nav.tabs button[data-view="rankings"]').click();
  });
  $("#cmp-add").addEventListener("click", () => {
    const got = parseShareCode(paste.value);
    const name = nameIn.value.trim() || got?.name || "";
    const say = (m) => { $("#cmp-msg").textContent = m; };
    if (!got) return say("That doesn't read as a Marvel Ranked share link.");
    if (!VALID_USER.test(name)) return say("Give it a name: letters, numbers, spaces, - and _.");
    if (account && name.toLowerCase() === account.trim().toLowerCase())
      return say("That's your own name. Your board can't be replaced from a link; use another name.");
    changeFriend(name, () => saveFriend(store, { ...got, name }));
    compareState.pending = null;
    compareState.b = `friend:${name.toLowerCase()}`;
    if (compareState.a === compareState.b) compareState.a = "me";
    compareState.msg = `${account ? "Saved" : "Added"} ${name}'s ranking${got.date ? ` from ${got.date}` : ""}. It's a snapshot: paste a newer link to refresh it.`;
    renderCompare();
  });
}

const views = {
  rankings: renderRankings, phases: renderPhases,
  vs: () => renderVsSource(vsSource),
  spiderman: renderSpiderman,
  xmen: renderXmen,
  heroes: renderHeroes,
  villains: renderVillains,
  legacy: renderLegacy,
  upcoming: renderUpcoming,
  compare: renderCompare,
};
for (const [name, draw] of Object.entries(views))
  if (name !== "upcoming" && name !== "compare") views[name] = () => { signedOut() ? $("#view").innerHTML = gatePanel() : draw(); };

let currentView = "rankings";

document.querySelector("nav.tabs").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-view]");
  if (!btn) return;
  const { view } = btn.dataset;
  // The tab lives in the URL hash so a reload or a shared link opens it, and Back returns
  // to the tab before; Rankings keeps the bare URL.
  if (view !== currentView) history.pushState(null, "", view === "rankings" ? location.pathname + location.search : `#${view}`);
  showView(view);
});

function showView(view) {
  closeGuessPop(); // a pick redraws Rankings, whatever tab is showing
  document.querySelectorAll("nav.tabs button").forEach((b) => { const on = b.dataset.view === view; b.classList.toggle("active", on); b.setAttribute("aria-pressed", on); });
  currentView = view;
  views[view]();
}

// One shared tooltip for every [data-tip] mark. pointerover covers both
// mouse hover and touch taps (a tap fires pointerover before pointerdown);
// tapping or hovering anything without a data-tip hides it again.
const tooltip = document.createElement("div");
tooltip.className = "tooltip";
document.body.appendChild(tooltip);
let tipFor = null;

document.addEventListener("pointerover", (e) => {
  const el = e.target.closest("[data-tip]");
  if (el === tipFor) return;
  tipFor = el;
  if (!el) { tooltip.classList.remove("show"); return; }
  tooltip.textContent = el.dataset.tip;
  tooltip.classList.add("show");
  const mark = el.querySelector("i") || el; // anchor to the bar fill, not the full column slot
  const r = mark.getBoundingClientRect();
  const x = Math.max(8, Math.min(r.left + r.width / 2 - tooltip.offsetWidth / 2,
    window.innerWidth - tooltip.offsetWidth - 8));
  const above = r.top - tooltip.offsetHeight - 8;
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${above >= 8 ? above : r.bottom + 8}px`;
});
window.addEventListener("scroll", () => { tipFor = null; tooltip.classList.remove("show"); }, true);

// Only the rows the banner can show: loading="lazy" still fetches the rows
// its overflow hides (they're inside the lazy-load distance), 20+ posters on a
// phone. Add everything, drop rows starting past the box (+ slack for the tilt)
// in the same task, before any fetch; re-run on resize so a wider screen fills.
const heroCovers = byRelease([...MOVIE_META.values()])
  .map((t) => coverThumb(COVERS[t], 250))
  .filter(Boolean);
function fillHero() {
  const bg = $("#hero-bg");
  bg.insertAdjacentHTML("beforeend", heroCovers.slice(bg.children.length)
    .map((src) => `<img src="${src}" alt="" loading="lazy">`).join(""));
  const limit = bg.clientHeight + 40;
  for (const img of [...bg.children]) if (img.offsetTop > limit) img.remove();
}
fillHero();
addEventListener("resize", fillHero);

// Account chip in the header. Signing in (or out) reloads: the board's
// storage keys (and Henry's starting pack) key off the account at boot.
// Signing out only forgets the name: that name's board stays in this browser.
const accountBox = $("#account");

function showSignin() {
  accountBox.innerHTML = `<form id="signin-form">
    <input id="signin-name" aria-label="Your name" maxlength="24" placeholder="your name" autocomplete="nickname"
      spellcheck="false" title="letters, numbers, spaces, - and _">
    <button>Start</button>
  </form>`;
  const input = $("#signin-name");
  input.focus();
  $("#signin-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (!VALID_USER.test(name)) { input.classList.add("bad"); input.focus(); return; }
    disk.setItem(USER_KEY, name);
    location.reload();
  });
}

// Save status beside the account chip: a brief "Saved" after each edit, or a
// warning that stays up when this browser won't keep the board.
const SAVE_TEXT = {
  saved: "✓ Saved",
  guest: "Not saved",
  blocked: "⚠ Not saved: this browser blocks storage",
  failed: "⚠ Not saved: storage full or blocked",
};
let saveTimer = null;
function saveStatus(state) {
  const el = $("#savestate");
  if (!el) return;
  el.textContent = SAVE_TEXT[state] ?? "";
  el.className = `savestate${state === "saved" ? "" : " bad"}`;
  clearTimeout(saveTimer);
  if (state === "saved") saveTimer = setTimeout(() => { el.textContent = ""; }, 2500);
}

function renderAccount() {
  if (!accountBox) return;
  const status = `<span id="savestate" class="savestate" role="status" aria-live="polite"></span>`;
  if (account) {
    accountBox.innerHTML = `${status}<span class="who" title="saved in this browser under this name, with no password">Ranking as <strong>${account}</strong></span>
      <button id="signout" title="forget the name; its rankings stay saved under it in this browser">switch name</button>`;
  } else {
    accountBox.innerHTML = `${status}<button id="signin" title="your rankings are saved in this browser under your name, with no password">Enter your name</button>`;
    $("#signin").addEventListener("click", showSignin);
  }
  if (disk.memory) saveStatus("blocked");
  $("#signout")?.addEventListener("click", () => {
    disk.removeItem(USER_KEY);
    $("#view").innerHTML = ""; // a slow reload must not leave the rankings up for the next person
    location.reload();
  });
}
renderAccount();

// Opens the tab a #<view> hash names; false when it names none (or Rankings).
function openFromHash() {
  let view = location.hash.slice(1);
  // A share link (#add=<code>) fills in the Compare tab's add form; nothing saves until "Add" is pressed.
  if (view.startsWith("add=")) {
    const got = parseShareCode(location.hash);
    compareState.pending = { text: location.hash.slice(1), name: got?.name ?? "", shared: true };
    if (!got) compareState.msg = "That link doesn't read as a Marvel Ranked share link.";
    // Signed out the link stays, so signing in (a reload) finds it again.
    if (account) history.replaceState(null, "", "#compare");
    view = "compare";
  }
  if (view.startsWith("quiz=")) { // over whatever a plain visit shows; the hash stays, so a reload starts it again
    openQuiz(parseShareCode(view));
    return false;
  }
  if (view === "rankings" || !Object.hasOwn(views, view)) return false;
  showView(view);
  return true;
}
// Back / Forward between tabs, or a tab link pasted into an already-open page. pushState never fires this, so no loop.
window.addEventListener("hashchange", () => { if (!openFromHash()) showView("rankings"); });
if (!openFromHash()) views.rankings();

// A picture that can't load (no signal, a cover host that is down) leaves its blank box, not a
// broken-image icon. Only where the title is written beside it: those have an empty alt.
document.addEventListener("error", (e) => { if (e.target.alt === "") e.target.style.visibility = "hidden"; }, true);

// Offline copy of the site (sw.js); the boards are on this device already.
navigator.serviceWorker?.register("sw.js").catch(() => {});
