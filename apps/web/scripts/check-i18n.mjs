import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const i18nDir = path.resolve(__dirname, '../src/i18n');

function extractKeysAndValues(filePath) {
  const source = fs.readFileSync(filePath, 'utf8');
  const entries = new Map();
  const regex = /^\s*([a-zA-Z0-9_]+)\s*:\s*'([^']*)'\s*,?$/gm;
  let match;
  while ((match = regex.exec(source)) !== null) {
    entries.set(match[1], match[2]);
  }
  return entries;
}

const locales = ['en', 'hi', 'mr'];
const catalogs = Object.fromEntries(
  locales.map((loc) => [loc, extractKeysAndValues(path.join(i18nDir, `${loc}.ts`))]),
);

const referenceKeys = [...catalogs.en.keys()];
if (referenceKeys.length === 0) {
  console.error('ERROR: Failed to extract any keys from en.ts');
  process.exit(1);
}

let hasError = false;

for (const loc of locales) {
  const map = catalogs[loc];
  const missing = referenceKeys.filter((k) => !map.has(k));
  const extra = [...map.keys()].filter((k) => !catalogs.en.has(k));
  const empty = [...map.entries()].filter(([, v]) => !v.trim()).map(([k]) => k);

  if (missing.length > 0) {
    console.error(`[i18n] Missing keys in ${loc}.ts:`, missing.join(', '));
    hasError = true;
  }
  if (extra.length > 0) {
    console.error(`[i18n] Extra keys in ${loc}.ts:`, extra.join(', '));
    hasError = true;
  }
  if (empty.length > 0) {
    console.error(`[i18n] Empty values in ${loc}.ts:`, empty.join(', '));
    hasError = true;
  }
}

if (hasError) {
  process.exit(1);
}

console.log(
  `[i18n] OK: All ${referenceKeys.length} keys present and non-empty across en, hi, and mr catalogs.`,
);
