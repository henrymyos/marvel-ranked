// releases.js is kept by hand: check its shape and the Upcoming tab's date logic.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const ctx = vm.createContext({});
vm.runInContext(read("data.js") + "\n" + read("releases.js") + "\n" + read("covers.js") +
  ";globalThis.r = { RELEASES, UPCOMING, COVERS, releasedSince, upcomingReleases, releaseLabel, releaseCountdown, releaseIcs };", ctx);
const { RELEASES, UPCOMING, COVERS, releasedSince, upcomingReleases, releaseLabel, releaseCountdown, releaseIcs } = ctx.r;
const plain = (x) => JSON.parse(JSON.stringify(x));

test("every release has a unique title, a type and a valid date or null", () => {
  const titles = RELEASES.map((r) => r.title);
  assert.equal(new Set(titles).size, titles.length);
  for (const r of RELEASES) {
    assert.ok(["movie", "show"].includes(r.type), `${r.title} type ${r.type}`);
    assert.ok(r.date === null || /^\d{4}(-\d{2}(-\d{2})?)?$/.test(r.date), `${r.title} date ${r.date}`);
    if (r.date?.length === 10) assert.ok(!Number.isNaN(Date.parse(r.date)), `${r.title} date ${r.date}`);
  }
});

test("every UPCOMING title (data.js) has a releases.js entry (add one, null = TBA)", () => {
  const known = new Set(RELEASES.map((r) => r.title));
  assert.deepEqual(plain(UPCOMING.filter((t) => !known.has(t))), []);
});

// A release joins the unranked pool on its date (releasedSince); without a cover it shows as a
// lettered placeholder. Fails up to a week early so the poster lands before release day.
test("every title out within the next week has a cover in covers.js", () => {
  const soon = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  assert.deepEqual(plain(releasedSince(new Set(), soon).map((r) => r.title).filter((t) => !COVERS[t])), []);
});

// Without one it is left out of the release-order covers and every phase chart.
test("every title out within the next two weeks has a phase", () => {
  const soon = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  assert.deepEqual(plain(releasedSince(new Set(), soon).filter((r) => r.phase == null).map((r) => r.title)), []);
});

test("upcomingReleases sorts soonest first, windows after exact dates, TBA last, drops past ones", () => {
  const list = plain(upcomingReleases(["Unlisted Thing", "New Show Season 1"], "2027-10-15", (t) => /season\b/i.test(t)));
  const keys = list.map((r) => r.date);
  assert.ok(!keys.includes("2026-12-18"), "a passed exact date drops out");
  assert.ok(keys.includes("2027-10") && keys.includes("2027"), "a window stays until it ends");
  assert.ok(keys.indexOf("2027-12-17") < keys.indexOf("2027"), "year window sorts after its exact dates");
  assert.ok(keys.indexOf("2027-10") < keys.indexOf("2027-12-17"));
  assert.deepEqual(list.slice(-2), [
    { title: "Unlisted Thing", type: "movie", date: null },
    { title: "New Show Season 1", type: "show", date: null },
  ]);
  const later = plain(upcomingReleases([], "2028-01-01", () => false)).map((r) => r.date);
  assert.ok(!later.includes("2027") && !later.includes("2027-10"), "windows drop once they end");
});

test("labels and countdowns", () => {
  assert.equal(releaseLabel("2026-12-18"), "Dec 18, 2026");
  assert.equal(releaseLabel("2027-10"), "Oct 2027");
  assert.equal(releaseLabel("2028"), "2028");
  assert.equal(releaseLabel(null), "TBA");
  assert.equal(releaseCountdown("2026-12-18", "2026-12-18"), "Out today");
  assert.equal(releaseCountdown("2026-12-18", "2026-12-17"), "Tomorrow");
  assert.equal(releaseCountdown("2026-12-18", "2026-11-24"), "In 24 days");
  assert.equal(releaseCountdown("2027-12-17", "2026-11-24"), "In 13 months");
  assert.equal(releaseCountdown("2027-10", "2026-11-24"), null);
  assert.equal(releaseCountdown(null, "2026-11-24"), null);
});

test("releasedSince: exact dates reached by today, not already in data.js, oldest first", () => {
  const titles = (known, today) => releasedSince(new Set(known), today).map((r) => r.title);
  assert.deepEqual(plain(titles([], "2026-12-17")), []);
  assert.deepEqual(plain(titles([], "2026-12-18")), ["Avengers: Doomsday"]);
  assert.deepEqual(plain(titles([], "2027-01-13")), ["Avengers: Doomsday", "Your Friendly Neighborhood Spider-Man Season 2"]);
  // Hand-moved into data.js: data.js wins. Year/month windows never count.
  assert.deepEqual(plain(titles(["Avengers: Doomsday"], "2027-12-31")), ["Your Friendly Neighborhood Spider-Man Season 2", "Avengers: Secret Wars"]);
});

test("a calendar event covers the release day only and escapes its title", () => {
  const ics = releaseIcs({ title: "Cloak, Dagger; Season 3", type: "show", date: "2027-12-31" });
  assert.match(ics, /DTSTART;VALUE=DATE:20271231\r\nDTEND;VALUE=DATE:20280101\r\n/);
  assert.ok(ics.includes("SUMMARY:Cloak\\, Dagger\\; Season 3 (Disney+)\r\n"));
});
