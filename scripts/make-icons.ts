/**
 * App icons for the web app manifest (npm run icons): the logo mark from src/ui/icons.tsx on the dark app
 * background. Writes public/icons/ (committed). Rendered by headless Chromium, so no image dependency.
 *   icon.svg            browser tab and any size
 *   icon-192.png, icon-512.png    manifest "any" (rounded tile)
 *   maskable-512.png    manifest "maskable" (full bleed, mark inside the 80% safe circle)
 *   apple-touch-icon.png 180 px (iOS/macOS add their own rounding)
 */
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const BG = '#0e1115';      // --bg (dark), also the manifest theme_color
const MARK = '#8aa9ff';    // --accent-text (dark)
const LOGO = '<path d="M12 2 21 7v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>';

/** The logo at `scale` of the tile (1 = 24 units across the whole tile), on a tile with corner radius `r` (0..0.5). */
function svg(scale: number, r: number): string {
  const s = 24 / scale, o = (24 - s) / 2; // viewBox so the 24-unit mark covers `scale` of the tile
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${o} ${o} ${s} ${s}">` +
    `<rect x="${o}" y="${o}" width="${s}" height="${s}" rx="${s * r}" fill="${BG}"/>` +
    `<g fill="none" stroke="${MARK}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${LOGO}</g></svg>`;
}

const out = join(import.meta.dirname, '..', 'public', 'icons');
mkdirSync(out, { recursive: true });
const tile = svg(0.62, 0.22), full = svg(0.5, 0), apple = svg(0.6, 0);
writeFileSync(join(out, 'icon.svg'), tile + '\n');

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function png(markup: string, size: number, file: string) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${markup.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.locator('svg').screenshot({ path: join(out, file), omitBackground: true });
}
await png(tile, 192, 'icon-192.png');
await png(tile, 512, 'icon-512.png');
await png(full, 512, 'maskable-512.png');
await png(apple, 180, 'apple-touch-icon.png');
await browser.close();
console.log('icons written to', out);
