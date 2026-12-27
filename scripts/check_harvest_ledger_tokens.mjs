#!/usr/bin/env node
/**
 * Harvest Ledger Token & Severity Parity Checker
 *
 * Verifies that the canonical token contract (`design/harvest-ledger.tokens.json`)
 * stays in sync across:
 *   1. `apps/web/src/app/tokens.css` & `apps/web/src/app/globals.css`
 *   2. `apps/web/src/app/layout.tsx`
 *   3. `apps/web/public/manifest.webmanifest`
 *   4. `KhetRaah_Harvest_Ledger_Prototype.html`
 *
 * Exits with code 0 on full parity, or code 1 with diagnostic messages on drift.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

const paths = {
  tokensJson: resolve(repoRoot, "design/harvest-ledger.tokens.json"),
  tokensCss: resolve(repoRoot, "apps/web/src/app/tokens.css"),
  globalsCss: resolve(repoRoot, "apps/web/src/app/globals.css"),
  layoutTsx: resolve(repoRoot, "apps/web/src/app/layout.tsx"),
  manifest: resolve(repoRoot, "apps/web/public/manifest.webmanifest"),
  prototypeHtml: resolve(repoRoot, "KhetRaah_Harvest_Ledger_Prototype.html"),
};

const errors = [];

function normalizeHex(hex) {
  const cleaned = String(hex).trim().toUpperCase();
  if (/^#[0-9A-F]{3}$/.test(cleaned)) {
    return (
      "#" +
      cleaned[1] +
      cleaned[1] +
      cleaned[2] +
      cleaned[2] +
      cleaned[3] +
      cleaned[3]
    );
  }
  return cleaned;
}

function parseCssVars(cssText) {
  const vars = new Map();
  const re = /(--[a-zA-Z0-9-]+)\s*:\s*([^;{}]+);/g;
  let match;
  while ((match = re.exec(cssText)) !== null) {
    vars.set(match[1].trim(), match[2].trim());
  }
  return vars;
}

function assertEqualHex(surface, label, actual, expected) {
  if (!actual) {
    errors.push(`[${surface}] Missing token ${label} (expected ${expected})`);
    return;
  }
  const normActual = normalizeHex(actual);
  const normExpected = normalizeHex(expected);
  if (normActual !== normExpected) {
    errors.push(
      `[${surface}] Token ${label} mismatch: got ${normActual}, expected ${normExpected}`
    );
  }
}

function assertContains(surface, content, needle, description) {
  if (!content.includes(needle)) {
    errors.push(`[${surface}] Missing required ${description}: expected ${JSON.stringify(needle)}`);
  }
}

const contract = JSON.parse(readFileSync(paths.tokensJson, "utf8"));
const tokensCss = readFileSync(paths.tokensCss, "utf8");
const globalsCss = readFileSync(paths.globalsCss, "utf8");
const layoutTsx = readFileSync(paths.layoutTsx, "utf8");
const manifest = JSON.parse(readFileSync(paths.manifest, "utf8"));
const prototypeHtml = readFileSync(paths.prototypeHtml, "utf8");

// 1. Check apps/web/src/app/tokens.css color tokens
const webVars = parseCssVars(tokensCss);
const webColorMap = {
  "--hl-paper": contract.colors.canvas,
  "--hl-white": contract.colors.surface,
  "--hl-surface-warm": contract.colors.surfaceWarm,
  "--hl-field-green": contract.colors.primary,
  "--hl-ink": contract.colors.ink,
  "--hl-sage": contract.colors.sage,
  "--hl-muted-olive": contract.colors.muted,
  "--hl-outline": contract.colors.outline,
  "--hl-border-interactive": contract.colors.borderInteractive,
  "--hl-amber": contract.colors.warningText,
  "--hl-warning-bg": contract.colors.warningBg,
  "--hl-red": contract.colors.errorText,
  "--hl-danger-bg": contract.colors.errorBg,
  "--hl-red-hover": contract.colors.errorHover,
  "--hl-info": contract.colors.infoText,
  "--hl-info-bg": contract.colors.infoBg,
};

for (const [cssVar, expectedHex] of Object.entries(webColorMap)) {
  assertEqualHex("apps/web/src/app/tokens.css", cssVar, webVars.get(cssVar), expectedHex);
}

const touchMinExpected = `${contract.accessibility.touchTargetMinPx}px`;
if (webVars.get("--touch-target-min") !== touchMinExpected) {
  errors.push(
    `[apps/web/src/app/tokens.css] --touch-target-min mismatch: got ${webVars.get("--touch-target-min")}, expected ${touchMinExpected}`
  );
}

// 2. Check apps/web/src/app/globals.css & layout.tsx
assertContains("apps/web/src/app/globals.css", globalsCss, '@import "./tokens.css";', "tokens.css import");
assertContains("apps/web/src/app/globals.css", globalsCss, "prefers-reduced-motion: reduce", "reduced-motion media query");
assertContains("apps/web/src/app/globals.css", globalsCss, ":focus-visible", "focus-visible rule");
assertContains("apps/web/src/app/globals.css", globalsCss, "tabular-nums", "tabular-nums numeric rule");
assertContains("apps/web/src/app/globals.css", globalsCss, "var(--touch-target-min)", "48px checkbox touch-target token usage");

for (const fontName of contract.typography.requiredFonts) {
  assertContains("apps/web/src/app/tokens.css", tokensCss, `"${fontName}"`, `typography font ${fontName}`);
}
assertContains("apps/web/src/app/layout.tsx", layoutTsx, "noto-sans-latin-wght-normal.woff2", "Noto Sans localFont loader");
assertContains(
  "apps/web/src/app/layout.tsx",
  layoutTsx,
  "noto-sans-devanagari-devanagari-wght-normal.woff2",
  "Noto Sans Devanagari localFont loader"
);

// 3. Check apps/web/public/manifest.webmanifest
assertEqualHex(
  "apps/web/public/manifest.webmanifest",
  "background_color",
  manifest.background_color,
  contract.manifest.background_color
);
assertEqualHex(
  "apps/web/public/manifest.webmanifest",
  "theme_color",
  manifest.theme_color,
  contract.manifest.theme_color
);

// 4. Check KhetRaah_Harvest_Ledger_Prototype.html color tokens, typography, severities, toasts, and SVG icons
const rootMatch = prototypeHtml.match(/:root\{([^}]+)\}/);
if (!rootMatch) {
  errors.push("[KhetRaah_Harvest_Ledger_Prototype.html] Missing :root CSS variable block");
} else {
  const protoVars = parseCssVars(rootMatch[1] + ";");
  const protoColorMap = {
    "--canvas": contract.colors.canvas,
    "--paper": contract.colors.surface,
    "--green": contract.colors.primary,
    "--ink": contract.colors.ink,
    "--sage": contract.colors.sage,
    "--muted": contract.colors.muted,
    "--line": contract.colors.outline,
    "--amber": contract.colors.warningText,
    "--warning": contract.colors.warningBg,
    "--red": contract.colors.errorText,
    "--error": contract.colors.errorBg,
    "--blue": contract.colors.infoText,
    "--info": contract.colors.infoBg,
  };
  for (const [cssVar, expectedHex] of Object.entries(protoColorMap)) {
    assertEqualHex(
      "KhetRaah_Harvest_Ledger_Prototype.html",
      cssVar,
      protoVars.get(cssVar),
      expectedHex
    );
  }
  const protoFontSans = protoVars.get("--font-sans") || "";
  for (const fontName of contract.typography.requiredFonts) {
    assertContains(
      "KhetRaah_Harvest_Ledger_Prototype.html",
      protoFontSans,
      `"${fontName}"`,
      `:root --font-sans font ${fontName}`
    );
  }
}

assertContains(
  "KhetRaah_Harvest_Ledger_Prototype.html",
  prototypeHtml,
  "STATUS_SEVERITY",
  "explicit STATUS_SEVERITY dictionary"
);
assertContains(
  "KhetRaah_Harvest_Ledger_Prototype.html",
  prototypeHtml,
  "'Needs correction':'warn'",
  "Needs correction warn severity mapping"
);
assertContains(
  "KhetRaah_Harvest_Ledger_Prototype.html",
  prototypeHtml,
  "'Source unavailable':'warn'",
  "Source unavailable warn severity mapping"
);
assertContains(
  "KhetRaah_Harvest_Ledger_Prototype.html",
  prototypeHtml,
  "'Variety / lot mismatch (SEED-04)':'error'",
  "SEED-04 mismatch error severity mapping"
);
for (const sev of Object.keys(contract.severities)) {
  assertContains(
    "KhetRaah_Harvest_Ledger_Prototype.html",
    prototypeHtml,
    `.toast.${sev}{`,
    `.toast.${sev} CSS severity style`
  );
}
assertContains(
  "KhetRaah_Harvest_Ledger_Prototype.html",
  prototypeHtml,
  "function msg(s,severity='ok')",
  "severity-aware msg() toast helper"
);
assertContains(
  "KhetRaah_Harvest_Ledger_Prototype.html",
  prototypeHtml,
  "prefers-reduced-motion:reduce",
  "reduced-motion media query"
);
assertContains(
  "KhetRaah_Harvest_Ledger_Prototype.html",
  prototypeHtml,
  ":focus-visible",
  "focus-visible outline rule"
);
assertContains(
  "KhetRaah_Harvest_Ledger_Prototype.html",
  prototypeHtml,
  "<svg ",
  "inline SVG icons"
);

const forbiddenDingbats = ["⌂", "▤", "●", "⚙", "♟", "▧", "◇", "▥", "▦"];
for (const dingbat of forbiddenDingbats) {
  if (prototypeHtml.includes(dingbat)) {
    errors.push(
      `[KhetRaah_Harvest_Ledger_Prototype.html] Legacy Unicode dingbat ${JSON.stringify(dingbat)} found; replace with inline SVG icon.`
    );
  }
}

if (errors.length > 0) {
  console.error("Harvest Ledger token parity check FAILED:\n");
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `Harvest Ledger token parity check PASSED (${Object.keys(webColorMap).length} web tokens, 2 manifest colors, 13 prototype tokens, typography, touch targets, severities, and SVG icons verified).`
);
