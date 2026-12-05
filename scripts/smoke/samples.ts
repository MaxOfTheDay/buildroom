/**
 * Samples: empty viewport → "Add sample build" (one undo step, planted issues listed), then Add → Browse sample parts…
 * (gallery screenshot at SMOKE_SHOT), pick two cards and add them next to the build: no overlaps with what was there.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const st = () => page.evaluate(() => { const s = (window as any).__buildroom.scene.getState(); return { name: s.build.name, parts: Object.values(s.build.parts).map((p: any) => `${p.name} ×${p.quantity}`), copies: Object.keys(s.build.instances).length, history: s.historyLabels?.length }; });
  const rows = () => page.evaluate(() => [...document.querySelectorAll('.tray-list tr')].map((tr) => tr.textContent));
  await page.getByRole('button', { name: 'Add sample build' }).click();
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(6000);
  const build = await st();
  const buildIssues = await rows();
  if (process.env.SMOKE_SHOT_BUILD) await page.screenshot({ path: process.env.SMOKE_SHOT_BUILD });
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Browse sample parts…' }).click();
  await page.waitForSelector('.sample-card img');
  await page.waitForTimeout(500);
  await page.locator('.sample-card', { hasText: 'Gift box' }).click();
  await page.locator('.sample-card', { hasText: 'Giant tree' }).click();
  if (process.env.SMOKE_SHOT) await page.screenshot({ path: process.env.SMOKE_SHOT });
  await page.getByRole('button', { name: 'Add 2 parts' }).click();
  await page.waitForFunction((n) => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > n, build.copies, { timeout: 30000 });
  await page.waitForTimeout(5000);
  return { build, buildIssues, after: await st(), afterIssues: await rows() };
}
