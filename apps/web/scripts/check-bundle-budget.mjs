import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const nextDir = path.resolve(__dirname, '../.next');
const BUDGET_BYTES = 250 * 1024; // 250 KB compressed initial route shell budget (PRD Section 14.3)

function gzipSize(filePath) {
  const buf = fs.readFileSync(filePath);
  return zlib.gzipSync(buf, { level: 9 }).length;
}

const appManifestPath = path.join(nextDir, 'app-build-manifest.json');
if (!fs.existsSync(appManifestPath)) {
  console.error('ERROR: .next/app-build-manifest.json not found. Run `npm run build` first.');
  process.exit(1);
}

const appManifest = JSON.parse(fs.readFileSync(appManifestPath, 'utf8'));
const pages = appManifest.pages ?? {};
const routesToCheck = ['/(farmer)/start/page', '/(farmer)/home/page', '/(farmer)/plan/page'];

let failed = false;

for (const routeKey of routesToCheck) {
  const assets = pages[routeKey];
  if (!assets || assets.length === 0) {
    console.error(`ERROR: Route ${routeKey} not found in app-build-manifest.json`);
    failed = true;
    continue;
  }

  const uniqueAssets = [...new Set(assets)].filter(
    (asset) => asset.endsWith('.js') || asset.endsWith('.css'),
  );

  let totalGzip = 0;
  for (const rel of uniqueAssets) {
    const abs = path.join(nextDir, rel);
    if (fs.existsSync(abs)) {
      totalGzip += gzipSize(abs);
    }
  }

  const kb = (totalGzip / 1024).toFixed(2);
  const status = totalGzip < BUDGET_BYTES ? 'PASS' : 'FAIL';
  console.log(`[budget] ${status} ${routeKey}: ${kb} KB gzipped (limit: 250.00 KB)`);

  if (totalGzip >= BUDGET_BYTES) {
    failed = true;
  }
}

if (failed) {
  console.error('ERROR: Initial compressed route shell exceeded the 250 KB KR-20 budget.');
  process.exit(1);
}
