/**
 * Browser storage (src/app/storage.ts): from 80% full the build menu says how full, from 95% its warning
 * dot shows; Firefox (which prompts for persist()) is never asked at start, only from "Keep builds in this
 * browser" in Settings. Storage and the user agent are faked by an init script, then the page reloads.
 */
import type { Page } from 'playwright-core';

async function withStorage(page: Page, fraction: number, firefox: boolean) {
  await page.addInitScript(`(() => {
    window.__persistCalls = 0;
    const s = navigator.storage;
    s.estimate = async () => ({ usage: ${fraction} * 1e9, quota: 1e9 });
    s.persisted = async () => false;
    s.persist = async () => { window.__persistCalls++; return true; };
    ${firefox ? `Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0' });` : ''}
  })()`);
}

export default async function (page: Page) {
  const r: Record<string, unknown> = {};
  const menu = page.getByRole('button', { name: /^Build file menu/ });
  const label = () => menu.getAttribute('aria-label');

  r.quietWhenRoomy = !/storage/i.test(await label() ?? '');

  await withStorage(page, 0.84, false);
  await page.reload();
  await page.waitForTimeout(2500);
  await menu.click();
  r.noteAt84 = await page.getByText('Browser storage 84% full. Save big builds as files.').isVisible();
  r.noDotAt84 = (await menu.locator('.unsaved').count()) === 0;
  await page.keyboard.press('Escape');
  r.chromeAskedQuietly = await page.evaluate(() => (window as unknown as { __persistCalls: number }).__persistCalls) === 1;

  const ctx = await page.context().browser()!.newContext({ viewport: { width: 1440, height: 900 } });
  const p2 = await ctx.newPage();
  await withStorage(p2, 0.97, true);
  await p2.goto(page.url());
  await p2.waitForTimeout(2500);
  const menu2 = p2.getByRole('button', { name: /^Build file menu/ });
  r.dotAt97 = (await menu2.locator('.unsaved').count()) === 1;
  r.firefoxNotAskedAtStart = await p2.evaluate(() => (window as unknown as { __persistCalls: number }).__persistCalls) === 0;
  await p2.getByRole('button', { name: 'Settings' }).click();
  const keep = p2.getByRole('button', { name: 'Keep builds in this browser' });
  await keep.waitFor({ timeout: 2000 });
  await keep.click();
  await p2.waitForTimeout(200);
  r.firefoxAskedOnClick = await p2.evaluate(() => (window as unknown as { __persistCalls: number }).__persistCalls) === 1;
  r.offerGoneOnceGranted = (await keep.count()) === 0;
  await ctx.close();
  return r;
}
