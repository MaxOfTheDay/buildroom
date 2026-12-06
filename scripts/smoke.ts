/**
 * Headless smoke check of the built app (software GPU: frame rates mean nothing here).
 * Usage: npx vite build && npx tsx scripts/smoke.ts [out.png] [--drop file ...]
 * SMOKE_HASH=?ui opens the gallery; SMOKE_FULL=1 captures the whole page; SMOKE_PRE runs JS after load.
 * SMOKE_STRICT=1 (CI) exits 1 on page errors or when a step result has a top-level `false`.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const out = args[0] && !args[0].startsWith('--') ? args.shift()! : '/tmp/buildroom.png';
const drop = args[0] === '--drop' ? args.slice(1) : [];
const root = 'dist';
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' }; // as GitHub Pages serves them
const server = createServer(async (req, res) => {
  try {
    const path = join(root, decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/\/$/, '/index.html'));
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(4318);

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  // headless Chrome hides scrollbars; SMOKE_SCROLLBARS=1 shows them (screenshots of scrolling panes)
  ignoreDefaultArgs: process.env.SMOKE_SCROLLBARS ? ['--hide-scrollbars'] : undefined });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('[smoke]')) errors.push(`${m.type()}: ${m.text()}`); });
await page.goto(`http://localhost:4318/${process.env.SMOKE_HASH ?? ''}`);
await page.waitForTimeout(1500);
if (process.env.SMOKE_PRE) console.log('pre:', await page.evaluate(process.env.SMOKE_PRE));
if (drop.length) {
  const files = await Promise.all(drop.map(async (f) => ({ name: basename(f), data: [...(await readFile(f))] })));
  await page.evaluate((files) => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(new File([new Uint8Array(f.data)], f.name));
    const el = document.querySelector('.viewport')!;
    el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true }));
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
  }, files);
  await page.waitForTimeout(Number(process.env.SMOKE_WAIT ?? 6000));
}
if (process.env.SMOKE_EVAL) console.log('eval:', await page.evaluate(process.env.SMOKE_EVAL));
// SMOKE_STEPS=path/to/steps.ts exporting `default async (page) => result` for real mouse/keyboard input
let failed: string[] = [];
if (process.env.SMOKE_STEPS) {
  const result = await (await import(process.env.SMOKE_STEPS)).default(page);
  console.log('steps:', result);
  if (result && typeof result === 'object') failed = Object.entries(result).filter(([, v]) => v === false).map(([k]) => k);
}
await page.screenshot({ path: out, fullPage: !!process.env.SMOKE_FULL });
console.log('screenshot:', out);
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
server.close();
if (process.env.SMOKE_STRICT && (errors.length || failed.length)) {
  console.error('smoke failed:', [...errors, ...failed.map((k) => `step ${k} is false`)].join('; '));
  process.exit(1);
}
