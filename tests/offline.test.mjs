// The offline copy is only complete if sw.js saves every file index.html loads.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const shell = new Function(`${read("sw.js").match(/const SHELL = \[[^\]]*\];/)[0]} return SHELL;`)();

test("every file index.html loads is saved for offline use, and exists", () => {
  const html = read("index.html").replace(/<!--[\s\S]*?-->/g, "");
  const used = [...html.matchAll(/<script src="([^"]+)"/g), ...html.matchAll(/<link rel="(?:stylesheet|preload|manifest)" href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(used.length >= 10);
  assert.deepEqual(used.filter((f) => !shell.includes(f)), []);
  // addAll fails as a whole on one missing file, which would switch offline use off.
  assert.deepEqual(shell.filter((f) => f !== "/" && !existsSync(new URL(`../${f}`, import.meta.url))), []);
});
