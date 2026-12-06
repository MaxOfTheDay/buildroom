/** Inspect stage: Repair (the stage header's next step, or the Issues panel's while the header offers something else) opens the preview (screenshot), Apply, check issues are gone, undo brings them back. */
import type { Page } from 'playwright-core';
import { openIssues } from './open-issues';
export default async function (page: Page) {
  const issues = () => page.evaluate(() => document.querySelectorAll('.tray-list [data-slot=issue-list] > li').length);
  await page.evaluate(() => (window as any).__buildroom.setStage('inspect'));
  await openIssues(page);
  const before = await issues();
  await page.locator('[data-fix="parts.repair"]').first().click(); // every Repair entry opens the preview
  await page.waitForFunction(() => !!document.querySelector('.preview-bar') && !/Preparing/.test(document.querySelector('.preview-bar')!.textContent!), null, { timeout: 20000 });
  await page.screenshot({ path: '/tmp/m2-preview.png' });
  await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).click();
  await page.waitForTimeout(800);
  const after = await issues();
  const history = await page.evaluate(() => (window as any).__buildroom.scene.getState().historyLabels.map((h: any) => h.label));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(800);
  const undone = await issues();
  return { before, after, history, undone };
}
