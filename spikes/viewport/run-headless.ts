/**
 * Smoke test of the built viewport spike in headless Chrome (software GPU).
 * Frame rates here say nothing about real hardware; the worker test does.
 * Run after `npm run spike:viewport`:  npx tsx spikes/viewport/run-headless.ts
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';

const root = 'spikes/viewport/dist';
const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try {
    const path = join(root, decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/\/$/, '/index.html'));
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(4317);

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://localhost:4317/');
await page.waitForFunction(() => document.getElementById('tris')?.textContent !== '–', null, { timeout: 60000 });
console.log('env:', await page.textContent('#env'));
console.log('scene:', await page.textContent('#nestinfo'), '| triangles', await page.textContent('#tris'), '| instances', await page.textContent('#inst'));
await page.waitForTimeout(3000);
console.log('fps (software GPU):', await page.textContent('#fps'), '| p95', await page.textContent('#p95'));
await page.screenshot({ path: 'spikes/viewport/headless.png' });
await page.click('#worker');
await page.waitForFunction(() => document.querySelectorAll('#workerrows tr').length === 2, null, { timeout: 180000 });
for (const row of await page.$$eval('#workerrows tr', (trs) => trs.map((tr) => tr.textContent))) console.log('worker test:', row);
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
server.close();
