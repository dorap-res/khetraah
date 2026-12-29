// Keep the existing CI entrypoint while checking the KhetRaah theme contract.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (file) =>
  readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const { colors } = JSON.parse(read("design/harvest-ledger.tokens.json"));
const css = read("apps/web/src/app/tokens.css");
const manifest = JSON.parse(read("apps/web/public/manifest.webmanifest"));
for (const [name, value] of Object.entries(colors)) {
  assert.ok(css.includes(`--${name}: ${value};`), `Theme mismatch for ${name}`);
}
assert.equal(manifest.theme_color, colors.primary);
assert.equal(manifest.background_color, colors.canvas);
function luminance(hex) {
  return hex
    .slice(1)
    .match(/../g)
    .map((c) => parseInt(c, 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, n, i) => sum + n * [0.2126, 0.7152, 0.0722][i], 0);
}
for (const [ink, background] of [
  ["surface", "primary"],
  ["muted", "canvas"],
  ["errorText", "canvas"],
]) {
  const a = luminance(colors[background]),
    b = luminance(colors[ink]);
  assert.ok(
    (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5,
    `Low contrast: ${ink} on ${background}`,
  );
}
