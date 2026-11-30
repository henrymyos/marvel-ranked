// Owner saves need the owner secret (Apps Script side) and the site sends it
// only for the owner account. Mocks only: nothing here talks to the real sheet.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const gs = readFileSync(new URL("../scripts/sheet-webapp.gs", import.meta.url), "utf8");

function webapp(secret) {
  const calls = [];
  const props = secret == null ? {} : { ownerSecret: secret };
  const ctx = vm.createContext({
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }) },
  });
  vm.runInContext(gs, ctx);
  // The sheet writers are stubbed: these tests only check who gets through.
  ctx.ownerPost_ = (body) => { calls.push(["owner", body]); return { ok: true, user: "Henry" }; };
  ctx.memberPost_ = (user, body) => { calls.push(["member", user]); return { ok: true, user }; };
  const post = (body) => ctx.doPost({ postData: { contents: JSON.stringify({ token: "change-me", ...body }) } });
  return { post, calls };
}

const movies = [{ t: "Iron Man", r: 0 }];

test("owner save without the secret is refused and writes nothing", () => {
  const { post, calls } = webapp("correct horse battery");
  for (const user of ["Henry", "henry", " HENRY "]) {
    assert.deepEqual(post({ user, movies }), { ok: false, error: "owner secret" });
  }
  assert.deepEqual(post({ movies }), { ok: false, error: "owner secret" }); // user defaults to the owner
  assert.deepEqual(post({ user: "Henry", movies, secret: "correct horse batterx" }), { ok: false, error: "owner secret" });
  assert.deepEqual(post({ user: "Henry", movies, secret: "correct" }), { ok: false, error: "owner secret" });
  assert.deepEqual(post({ user: "Henry", movies, secret: ["correct horse battery"] }), { ok: false, error: "owner secret" });
  assert.equal(calls.length, 0);
});

test("owner save with the right secret goes through", () => {
  const { post, calls } = webapp("correct horse battery");
  assert.equal(post({ user: "Henry", movies, secret: "correct horse battery" }).ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "owner");
});

test("no ownerSecret property set = owner saves refused (fails closed)", () => {
  for (const secret of [null, ""]) {
    const { post, calls } = webapp(secret);
    assert.deepEqual(post({ user: "Henry", movies, secret: "" }), { ok: false, error: "owner secret" });
    assert.deepEqual(post({ user: "Henry", movies }), { ok: false, error: "owner secret" });
    assert.equal(calls.length, 0);
  }
});

test("friends' accounts still save with just a username", () => {
  const { post, calls } = webapp("correct horse battery");
  assert.equal(post({ user: "Sam", movies }).ok, true);
  assert.deepEqual(calls, [["member", "Sam"]]);
  assert.deepEqual(post({ user: "Henry", movies, token: "nope" }), { ok: false, error: "bad token" });
});

// Client side: the postSync block from app.js, run against a fake fetch.
const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const block = app.match(/const SECRET_KEY = [\s\S]*?\nfunction postSync[\s\S]*?\n}\n/)[0];

function client(account, stored, reply = { ok: true }) {
  const sent = [];
  const mem = new Map(stored ? [["marvelRankedOwnerSecret", stored]] : []);
  const ctx = vm.createContext({
    account,
    SYNC: { url: "https://example.test/exec", token: "t" },
    store: { getItem: (k) => mem.get(k) ?? null, removeItem: (k) => mem.delete(k) },
    renderAccount: () => { ctx.rendered = (ctx.rendered || 0) + 1; },
    fetch: async (url, opts) => { sent.push(JSON.parse(opts.body)); return { json: async () => reply }; },
  });
  vm.runInContext(`${block};globalThis.api = { postSync, state: () => ({ ownerSecret, refused }) };`, ctx);
  return { ...ctx.api, sent, mem, ctx };
}

test("site sends the secret for the owner only", async () => {
  const owner = client("Henry", "s3cret");
  await owner.postSync({ guesses: {} });
  assert.equal(owner.sent[0].secret, "s3cret");
  assert.equal(owner.sent[0].user, "Henry");

  const friend = client("Sam", "s3cret");
  await friend.postSync({ guesses: {} });
  assert.equal("secret" in friend.sent[0], false);

  const noKey = client("Henry", null);
  await noKey.postSync({ guesses: {} });
  assert.equal("secret" in noKey.sent[0], false); // old web app still accepts this
});

test("a refused owner save keeps the edit and asks for the secret again", async () => {
  const c = client("Henry", "wrong", { ok: false, error: "owner secret" });
  await c.postSync({ movies, unwatched: [] });
  await c.postSync({ guesses: { x: 1 } });
  const { ownerSecret, refused } = c.state();
  assert.equal(ownerSecret, null);
  assert.equal(c.mem.has("marvelRankedOwnerSecret"), false);
  assert.deepEqual(JSON.parse(JSON.stringify(refused)), { movies, unwatched: [], guesses: { x: 1 } });
  assert.equal(c.ctx.rendered, 2);
});
