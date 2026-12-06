/**
 * Precache budget (installable-app plan): every install and every update downloads what the service worker
 * precaches, so it stays under 6 MB. Reads the precache list from dist/sw.js and the sizes from dist/.
 * `npx vite build && npx tsx scripts/check-precache.ts` (CI). Big, rarely used files belong in runtime caches
 * (vite.config.ts `offline()`), like the STEP reader.
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const BUDGET = 6 * 1024 * 1024;
const sw = readFileSync('dist/sw.js', 'utf8');
const urls = [...sw.matchAll(/\burl:"([^"]+)"/g)].map((m) => m[1]);
if (!urls.length) { console.error('dist/sw.js lists no precache entries: was the build made with the service worker?'); process.exit(1); }
const sizes = urls.map((u) => ({ u, size: statSync(join('dist', u)).size })).sort((a, b) => b.size - a.size);
const total = sizes.reduce((s, e) => s + e.size, 0);
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(2)} MB`;
console.log(`precache: ${urls.length} files, ${mb(total)} of ${mb(BUDGET)}`);
for (const e of sizes.slice(0, 5)) console.log(`  ${mb(e.size).padStart(8)}  ${e.u}`);
if (total > BUDGET) { console.error(`precache is over budget by ${mb(total - BUDGET)}: move big, rarely used files to a runtime cache`); process.exit(1); }
