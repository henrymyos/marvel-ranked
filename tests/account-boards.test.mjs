// Each signed-in name keeps its own board: boardKeys picks the storage keys,
// claimSharedBoard hands the pre-split shared board to one name only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const src = app.match(/const boardKeys[\s\S]*?\n};\n[\s\S]*?\nfunction claimSharedBoard[\s\S]*?\n}\n/)[0];
const ctx = vm.createContext({});
vm.runInContext(`${src};globalThis.keys = boardKeys; globalThis.claim = claimSharedBoard;`, ctx);
const { keys, claim } = ctx;

const memStore = (init = {}) => {
  const m = new Map(Object.entries(init));
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
};

test("names get separate keys; case and spacing don't split one name", () => {
  assert.deepEqual([...keys(null)], ["marvelRankedEdits.v2", "marvelRankedGuesses.v2"]);
  assert.deepEqual([...keys("Henry")], ["marvelRankedEdits.v2:henry", "marvelRankedGuesses.v2:henry"]);
  assert.deepEqual([...keys(" henry ")], [...keys("HENRY")]);
  assert.notDeepEqual([...keys("Henry")], [...keys("Bob")]);
});

test("the first name claims a copy of the shared board, later names start empty", () => {
  const s = memStore({ "marvelRankedEdits.v2": "E", "marvelRankedGuesses.v2": "G" });
  claim(s, "Henry");
  assert.equal(s.getItem("marvelRankedEdits.v2:henry"), "E");
  assert.equal(s.getItem("marvelRankedGuesses.v2:henry"), "G");
  assert.equal(s.getItem("marvelRankedEdits.v2"), "E", "plain keys stay as the signed-out board");
  claim(s, "Bob");
  assert.equal(s.getItem("marvelRankedEdits.v2:bob"), null);
  assert.equal(s.getItem("marvelRankedGuesses.v2:bob"), null);
});

test("a name with its own board is never overwritten by the shared one", () => {
  const s = memStore({ "marvelRankedEdits.v2": "shared", "marvelRankedGuesses.v2:bob": "mine" });
  claim(s, "Bob");
  assert.equal(s.getItem("marvelRankedEdits.v2:bob"), null);
  assert.equal(s.getItem("marvelRankedGuesses.v2:bob"), "mine");
});

test("signed out claims nothing", () => {
  const s = memStore({ "marvelRankedEdits.v2": "E" });
  claim(s, null);
  assert.equal(s.m.size, 1);
});

test("a copy that runs out of storage leaves the claim for the next visit", () => {
  const s = memStore({ "marvelRankedEdits.v2": "E", "marvelRankedGuesses.v2": "G" });
  const set = s.setItem;
  s.setItem = (k, v) => { if (k === "marvelRankedGuesses.v2:henry") throw new Error("QuotaExceededError"); set(k, v); };
  assert.throws(() => claim(s, "Henry"));
  assert.equal(s.getItem("marvelRankedSharedClaimed"), null, "claim not spent");
  assert.equal(s.getItem("marvelRankedEdits.v2:henry"), null, "no half-copied board");
  s.setItem = set;
  claim(s, "Henry");
  assert.equal(s.getItem("marvelRankedEdits.v2:henry"), "E");
  assert.equal(s.getItem("marvelRankedGuesses.v2:henry"), "G");
});

test("a storage error while claiming can't stop the app from booting", () => {
  assert.match(app, /try \{ claimSharedBoard\(store, account\); \} catch/);
});
