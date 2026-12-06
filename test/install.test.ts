import { describe, expect, it } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { installWay, isMacSafari } from '../src/app/install';

const UA = {
  safari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  chrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
};

describe('install', () => {
  it('offers the browser prompt, else Safari steps, never once installed', () => {
    const prompt = {} as never;
    expect(installWay({ prompt, installed: false, safariDock: false })).toBe('prompt');
    expect(installWay({ prompt: null, installed: false, safariDock: true })).toBe('safari');
    expect(installWay({ prompt: null, installed: false, safariDock: false })).toBeNull();
    expect(installWay({ prompt, installed: true, safariDock: true })).toBeNull();
  });

  it('knows desktop Safari from the browsers that also say Safari', () => {
    expect(isMacSafari(UA.safari)).toBe(true);
    expect(isMacSafari(UA.safari, 5)).toBe(false); // iPad asks for a desktop site
    expect(isMacSafari(UA.chrome)).toBe(false);
    expect(isMacSafari(UA.edge)).toBe(false);
    expect(isMacSafari(UA.firefox)).toBe(false);
  });
});

describe('web app manifest', () => {
  const root = join(import.meta.dirname, '..');
  const m = JSON.parse(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8'));
  const html = readFileSync(join(root, 'index.html'), 'utf8');

  it('is installable from the Pages sub-path: relative start, scope and a fixed id', () => {
    expect(m).toMatchObject({ id: './', start_url: './', scope: './', display: 'standalone', name: 'Buildroom' });
    expect(m.theme_color).toBe(m.background_color);
    expect(html).toContain('<link rel="manifest" href="./manifest.webmanifest">');
    expect(html).toContain(`<meta name="theme-color" content="${m.theme_color}">`);
  });

  it('has 192 and 512 icons plus a maskable one, and every file exists at its stated size', () => {
    const png = (m.icons as { src: string; sizes: string; type: string; purpose: string }[]).filter((i) => i.type === 'image/png');
    expect(png.map((i) => `${i.sizes} ${i.purpose}`).sort()).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
    for (const i of [...png, { src: 'icons/apple-touch-icon.png', sizes: '180x180' }]) {
      const b = readFileSync(join(root, 'public', i.src));
      expect(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`).toBe(i.sizes); // PNG IHDR width/height
    }
    expect(existsSync(join(root, 'public/icons/icon.svg'))).toBe(true);
  });

  it('asks no third party for fonts', () => {
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });
});
