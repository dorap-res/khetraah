#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const localesDir = path.resolve(__dirname, '..', 'src', 'locales');
const requiredLocales = ['en-IN', 'hi-IN', 'mr-IN'];

function flattenKeys(obj, prefix = '') {
  const result = new Map();
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [k, v] of flattenKeys(value, fullKey)) {
        result.set(k, v);
      }
    } else {
      result.set(fullKey, value);
    }
  }
  return result;
}

function extractPlaceholders(str) {
  if (typeof str !== 'string') return [];
  return Array.from(str.matchAll(/\{([a-zA-Z0-9_]+)\}/g), (m) => m[1]).sort();
}

const catalogs = new Map();
for (const locale of requiredLocales) {
  const filePath = path.join(localesDir, `${locale}.json`);
  if (!fs.existsSync(filePath)) {
    console.error(`Missing locale catalog: ${filePath}`);
    process.exit(1);
  }
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  catalogs.set(locale, flattenKeys(parsed));
}

const baseCatalog = catalogs.get('en-IN');
let errorCount = 0;

for (const [locale, map] of catalogs.entries()) {
  for (const [key, baseVal] of baseCatalog.entries()) {
    if (!map.has(key)) {
      console.error(`[${locale}] Missing key: ${key}`);
      errorCount++;
      continue;
    }
    const val = map.get(key);
    if (typeof val !== 'string' || val.trim().length === 0) {
      console.error(`[${locale}] Empty or non-string value for key: ${key}`);
      errorCount++;
      continue;
    }
    const basePh = extractPlaceholders(baseVal).join(',');
    const locPh = extractPlaceholders(val).join(',');
    if (basePh !== locPh) {
      console.error(`[${locale}] Placeholder mismatch for "${key}": expected {${basePh}}, got {${locPh}}`);
      errorCount++;
    }
  }

  for (const key of map.keys()) {
    if (!baseCatalog.has(key)) {
      console.error(`[${locale}] Extra key not in en-IN: ${key}`);
      errorCount++;
    }
  }
}

if (errorCount > 0) {
  console.error(`i18n check failed with ${errorCount} error(s).`);
  process.exit(1);
}

console.log(`i18n check passed: ${baseCatalog.size} keys verified across ${requiredLocales.join(', ')}.`);
