// The movies/shows/both, streak-level and source toggles say which one is on, not only by colour.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("every toggle button has aria-pressed", () => {
  const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  const buttons = app.match(/<button class="segbtn.*?<\/button>/g);
  assert.equal(buttons.length, 5);
  for (const b of buttons) assert.match(b, /aria-pressed=/);
});
