#!/usr/bin/env node
/**
 * Verifies that the compressed initial PWA shell (shared framework + layout JS + CSS)
 * stays strictly under 250 KB (256,000 bytes).
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const nextDir = path.resolve(__dirname, "../.next");
const MAX_GZIP_BYTES = 250 * 1024; // 256,000 bytes

const buildManifestPath = path.join(nextDir, "build-manifest.json");
const appBuildManifestPath = path.join(nextDir, "app-build-manifest.json");

if (!fs.existsSync(buildManifestPath)) {
  console.error("ERROR: .next/build-manifest.json not found. Run `npm run build` first.");
  process.exit(1);
}

const buildManifest = JSON.parse(fs.readFileSync(buildManifestPath, "utf8"));
const shellFiles = new Set();

for (const file of buildManifest.rootMainFiles ?? []) {
  shellFiles.add(file);
}
for (const file of buildManifest.polyfillFiles ?? []) {
  shellFiles.add(file);
}

if (fs.existsSync(appBuildManifestPath)) {
  const appManifest = JSON.parse(fs.readFileSync(appBuildManifestPath, "utf8"));
  const layoutAssets = appManifest.pages?.["/layout"] ?? [];
  for (const file of layoutAssets) {
    shellFiles.add(file);
  }
}

let totalRaw = 0;
let totalGzip = 0;
const breakdown = [];

for (const relFile of shellFiles) {
  const fullPath = path.join(nextDir, relFile);
  if (!fs.existsSync(fullPath)) continue;
  const buf = fs.readFileSync(fullPath);
  const gz = zlib.gzipSync(buf, { level: 9 });
  totalRaw += buf.length;
  totalGzip += gz.length;
  breakdown.push({ file: relFile, rawKB: (buf.length / 1024).toFixed(1), gzKB: (gz.length / 1024).toFixed(1) });
}

console.log("Initial PWA Shell Bundle Breakdown:");
for (const item of breakdown) {
  console.log(`  - ${item.file}: ${item.rawKB} KB raw / ${item.gzKB} KB gzip`);
}
const totalGzipKB = (totalGzip / 1024).toFixed(2);
console.log(`Total initial shell: ${(totalRaw / 1024).toFixed(2)} KB raw / ${totalGzipKB} KB gzip (budget: 250.00 KB)`);

if (totalGzip >= MAX_GZIP_BYTES) {
  console.error(`FAIL: Compressed shell size ${totalGzipKB} KB exceeds 250 KB budget.`);
  process.exit(1);
}
console.log("PASS: Compressed shell size is under the 250 KB budget.");
