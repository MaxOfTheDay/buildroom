/** Empty state → "Samples with issues": parts import, Inspect stage opens, tray lists the planted issues; undo removes them in one step. */
import type { Page } from 'playwright-core';
import { openIssues } from './open-issues';
export default async function (page: Page) {
  await page.getByRole('button', { name: process.env.SMOKE_SAMPLE_BUTTON ?? 'Samples with issues', exact: true }).click();
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 20000 });
  await page.waitForTimeout(3000);
  const st = () => page.evaluate(() => { const s = (window as any).__buildroom.scene.getState(); return { stage: s.stage, parts: Object.values(s.build.parts).map((p: any) => p.name), instances: Object.keys(s.build.instances).length, history: s.historyLabels }; });
  const after = await st();
  await openIssues(page);
  const rows = await page.evaluate(() => [...document.querySelectorAll('.tray-list [data-slot=issue-list] > li')].map((tr) => tr.textContent));
  const shot = process.env.SMOKE_SHOT; if (shot) await page.screenshot({ path: shot });
  if (process.env.SMOKE_UNDO) { await page.evaluate(() => (window as any).__buildroom.undo()); await page.waitForTimeout(500); }
  return { after, rows, afterUndo: process.env.SMOKE_UNDO ? await st() : undefined };
}
