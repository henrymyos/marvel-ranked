// Dragging a row to a screen edge scrolls the page: phones could not reach the
// rankings from the lower half of the unranked list.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const src = app.slice(app.indexOf("const DRAG_EDGE"), app.indexOf("// Rows drag freely across"));
const step = new Function(`${src}; return dragScrollStep;`)();

test("scrolls only near an edge, toward it, faster the closer", () => {
  assert.equal(step(400, 800, 16), 0);
  assert.equal(step(80, 800, 16), 0);
  assert.equal(step(720, 800, 16), 0);
  assert.ok(step(20, 800, 16) < step(60, 800, 16) && step(60, 800, 16) < 0);
  assert.equal(step(780, 800, 16), -step(20, 800, 16));
});

test("speed is capped outside the window and after a stalled frame", () => {
  assert.equal(step(-500, 800, 16), -16);
  assert.equal(step(0, 800, 5000), -100);
});
