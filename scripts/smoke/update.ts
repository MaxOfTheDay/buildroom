/**
 * New version notice (src/app/updates.ts): a newer version.json shows the top-bar mark without moving the bar,
 * nothing opens or reloads by itself, Reload waits for a drag to end, and the build is back after the reload.
 * Run with fixtures dropped (CI).
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const r: Record<string, unknown> = {};
  const search = page.getByRole('button', { name: 'Search commands' });
  const parts = () => page.evaluate(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length);
  const before = { x: (await search.boundingBox())!.x, parts: await parts() };
  r.hasParts = before.parts > 0;
  r.noMarkAtRest = (await page.getByRole('button', { name: 'New version available' }).count()) === 0;

  await page.route('**/version.json*', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ commit: 'zzzzzzz', built: new Date().toISOString() }) }));
  r.checkFound = await page.evaluate(() => (window as any).__buildroom.checkUpdate());
  const mark = page.getByRole('button', { name: 'New version available' });
  await mark.waitFor({ timeout: 2000 });
  r.barDidNotMove = Math.abs((await search.boundingBox())!.x - before.x) < 0.5;
  r.noticeClosedUntilClicked = (await page.getByLabel('New version', { exact: true }).count()) === 0;

  await mark.click();
  const reloadBtn = page.getByRole('button', { name: 'Reload now' });
  await reloadBtn.waitFor({ timeout: 2000 });
  // a drag is under way: Reload must wait for it
  await page.evaluate(() => { document.documentElement.classList.add('dragging'); (window as any).__notReloaded = true; });
  await reloadBtn.click();
  await page.waitForTimeout(600);
  r.waitsForDrag = await page.evaluate(() => (window as any).__notReloaded === true).catch(() => false);
  const nav = page.waitForEvent('load', { timeout: 10_000 });
  await page.evaluate(() => document.documentElement.classList.remove('dragging'));
  await nav;
  await page.waitForTimeout(2500);
  r.reloaded = await page.evaluate(() => (window as any).__notReloaded === undefined);
  r.buildKept = (await parts()) === before.parts;
  await page.unroute('**/version.json*');
  return r;
}
