// Shared by the tests that run the whole site.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
// app.js whole, on a page that does nothing: every element accepts everything.
export function site(saved = {}) {
  const el = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? undefined
    : k in t ? t[k] : k === "children" || k === "querySelectorAll" ? (k === "children" ? [] : () => []) : k === "contains" ? () => false : el()),
    set: (t, k, v) => { t[k] = v; return true; }, apply: () => el() });
  const mem = new Map(Object.entries(saved));
  const localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i], get length() { return mem.size; } };
  const document = { querySelector: () => el(), querySelectorAll: () => [], createElement: () => el(), addEventListener() {}, removeEventListener() {}, body: el() };
  const c = vm.createContext({ document, localStorage, window: { addEventListener() {}, removeEventListener() {} }, addEventListener() {}, navigator: {}, location: { hash: "" },
    history: {}, matchMedia: () => ({ matches: false }), setTimeout: () => 0, clearTimeout() {}, TextEncoder, TextDecoder, btoa, atob });
  for (const f of ["data.js", "releases.js", "imdb.js", "rt.js", "covers.js", "characters.js", "app.js"]) vm.runInContext(read(f), c);
  return { run: (code) => vm.runInContext(code, c), json: (code) => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, c)), mem };
}
