// "Did it live up to it?" on Stats: ratings against the expected ratings picked before them.
import test from "node:test";
import assert from "node:assert/strict";
import { site } from "./site.mjs";

const board = (movies, shows, guesses) => site({
  marvelRankedUser: "Pat", marvelRankedSharedClaimed: "Pat",
  "marvelRankedEdits.v2:pat": JSON.stringify({ movies, shows, unwatched: [] }),
  "marvelRankedGuesses.v2:pat": JSON.stringify(guesses),
}).run("expectedPanel()");
const row = (html) => [...html.matchAll(/class="vsrow" title="([^"]*)"/g)].map((m) => m[1]);

test("only titles with both numbers, biggest surprise first", () => {
  const html = board([{ t: "Thor", r: 7 }, { t: "Avengers: Doomsday", r: 6 }], [{ t: "Loki Season 1", r: 8 }],
    { "Avengers: Doomsday": 9, "Loki Season 1": 7, "WandaVision": 5, __heroes: ["Thor"] });
  assert.deepEqual(row(html), ["Avengers: Doomsday — rated 6, expected 9", "Loki Season 1 — rated 8, expected 7"]);
  assert.match(html, /2 titles, 1 worse than you expected on average\./);
});

test("an expected 0 counts, and one title has no average", () => {
  assert.match(board([{ t: "Thor", r: 4 }], [], { Thor: 0 }), /1 title, 4 better than you expected\./);
  assert.match(board([{ t: "Thor", r: 4 }], [], { Thor: 4 }), /1 title, just what you expected\./);
});

test("no panel without a title that has both", () => {
  assert.equal(board([{ t: "Thor", r: 7 }], [], { "Avengers: Doomsday": 9 }), "");
});
