#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const nextDir = path.resolve(__dirname, '..', '.next');

const BUDGET_BYTES = 250 * 1024; // 250 KB compressed shell budget

const buildManifestPath = path.join(nextDir, 'build-manifest.json');
const appBuildManifestPath = path.join(nextDir, 'app-build-manifest.json');

if (!fs.existsSync(buildManifestPath) || !fs.existsSync(appBuildManifestPath)) {
  console.error('Missing .next build manifests. Run `npm run build` first.');
  process.exit(1);
}

const buildManifest = JSON.parse(fs.readFileSync(buildManifestPath, 'utf8'));
const appBuildManifest = JSON.parse(fs.readFileSync(appBuildManifestPath, 'utf8'));

const shellAssets = new Set();

for (const file of buildManifest.rootMainFiles ?? []) {
  shellAssets.add(file);
}
for (const file of buildManifest.polyfillFiles ?? []) {
  shellAssets.add(file);
}

// Include layout and /home initial shell chunks
const shellRoutes = ['/layout', '/(farmer)/layout', '/(farmer)/home/page'];
for (const route of shellRoutes) {
  for (const file of appBuildManifest.pages?.[route] ?? []) {
    shellAssets.add(file);
  }
}

let totalRaw = 0;
let totalGzip = 0;
const breakdown = [];

for (const relPath of shellAssets) {
  const fullPath = path.join(nextDir, relPath);
  if (!fs.existsSync(fullPath)) continue;
  const content = fs.readFileSync(fullPath);
  const gz = zlib.gzipSync(content, { level: 9 });
  totalRaw += content.length;
  totalGzip += gz.length;
  breakdown.push({ file: relPath, raw: content.length, gzip: gz.length });
}

breakdown.sort((a, b) => b.gzip - a.gzip);

console.log('=== KhetRaah Initial Shell Bundle Budget ===');
for (const item of breakdown) {
  console.log(`  ${(item.gzip / 1024).toFixed(1).padStart(6)} KB gz (${(item.raw / 1024).toFixed(1).padStart(6)} KB raw)  ${item.file}`);
}
console.log('--------------------------------------------');
console.log(`Total initial shell: ${(totalGzip / 1024).toFixed(2)} KB gzipped (${(totalRaw / 1024).toFixed(2)} KB raw)`);
console.log(`Budget limit:        ${(BUDGET_BYTES / 1024).toFixed(2)} KB gzipped`);

if (totalGzip > BUDGET_BYTES) {
  console.error(`FAIL: Initial shell compressed size ${(totalGzip / 1024).toFixed(2)} KB exceeds 250 KB budget.`);
  process.exit(1);
}

console.log('PASS: Initial shell is within the 250 KB compressed budget.');
