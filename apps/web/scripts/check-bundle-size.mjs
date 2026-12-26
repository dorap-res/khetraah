import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const MAX_COMPRESSED_BYTES = 250 * 1024; // 250 KB compressed route shell budget (PRD 14.3 / Buildbook Section 7)
const nextDir = path.resolve(process.cwd(), '.next');
const appBuildManifestPath = path.join(nextDir, 'app-build-manifest.json');

if (!fs.existsSync(appBuildManifestPath)) {
  console.error('Missing .next/app-build-manifest.json. Run `npm run build` first.');
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(appBuildManifestPath, 'utf8'));
const pages = manifest.pages ?? {};

let failed = false;
for (const [route, assets] of Object.entries(pages)) {
  const uniqueAssets = Array.from(new Set(assets));
  let routeGzipBytes = 0;

  for (const relAsset of uniqueAssets) {
    if (!relAsset.endsWith('.js') && !relAsset.endsWith('.css')) continue;
    const fullPath = path.join(nextDir, relAsset);
    if (!fs.existsSync(fullPath)) continue;
    const buf = fs.readFileSync(fullPath);
    routeGzipBytes += zlib.gzipSync(buf, { level: 9 }).length;
  }

  const kb = (routeGzipBytes / 1024).toFixed(1);
  const status = routeGzipBytes <= MAX_COMPRESSED_BYTES ? 'PASS' : 'FAIL';
  console.log(`${status}: ${route} compressed route shell = ${kb} KB (budget: 250.0 KB)`);
  if (routeGzipBytes > MAX_COMPRESSED_BYTES) {
    failed = true;
  }
}

if (failed) {
  console.error('One or more route shells exceeded the 250 KB compressed budget.');
  process.exit(1);
}

console.log('All route shells are within the 250 KB compressed budget.');
