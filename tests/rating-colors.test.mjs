// Rating cells (whole and blended averages) keep WCAG AA text contrast.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const grab = (re) => app.match(re)[0];
const ctx = vm.createContext({});
vm.runInContext([
  grab(/const RATING_COLORS = [\s\S]*?\n\];\n/),
  grab(/function mixHex[\s\S]*?\n}\n/),
  grab(/function contrast[\s\S]*?\n}\n/),
  grab(/function ratingColor[\s\S]*?\n}\n/),
  "globalThis.out = { RATING_COLORS, contrast, ratingColor, mixHex };",
].join("\n"), ctx);
const { RATING_COLORS, contrast, ratingColor, mixHex } = ctx.out;

test("contrast matches known WCAG ratios", () => {
  assert.equal(contrast("#ffffff", "#000000"), 21);
  assert.equal(contrast("#777777", "#777777"), 1);
});

test("every rating from 0 to 10 in 0.01 steps has at least 4.5:1 text contrast", () => {
  for (let i = 0; i <= 1000; i++) {
    const r = i / 100, { bg, ink } = ratingColor(r);
    assert.ok(contrast(bg, ink) >= 4.5, `${r}: ${ink} on ${bg} = ${contrast(bg, ink).toFixed(2)}`);
  }
});

test("whole ratings still use their palette stop unchanged", () => {
  for (let r = 0; r <= 10; r++) assert.equal(ratingColor(r), RATING_COLORS[r]);
});

test("poster placeholder initials (.noimg) keep AA contrast on the poster background", () => {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const muted = css.match(/--text-muted:\s*(#[0-9a-f]{6})/i)[1];
  const colors = [...css.matchAll(/\.noimg\s*\{([^}]*)\}/g)]
    .map((m) => m[1].match(/(?:^|[\s;])color:\s*([^;]+);/)?.[1].trim())
    .filter(Boolean);
  assert.ok(colors.length >= 4);
  for (const color of colors) {
    const hex = color === "var(--text-muted)" ? muted : color;
    assert.ok(contrast(hex, "#1c1c24") >= 4.5, `${color} on #1c1c24`);
  }
});

test("the small number on every rating line reads on the page's background", () => {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const white = Number(css.match(/\.tierline b \{.*var\(--c\), #fff (\d+)%/)[1]) / 100;
  RATING_COLORS.forEach(({ bg }, r) => {
    const seen = contrast(mixHex(bg, "#ffffff", white), "#1a1a19");
    assert.ok(seen >= 4.5, `${r}: ${seen.toFixed(2)}`);
  });
});
