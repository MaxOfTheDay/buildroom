/** Inspect stage: Preview repair (screenshot), Apply, check issues are gone, undo brings them back. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const issues = () => page.evaluate(() => document.querySelectorAll('.tray-list tr').length);
  await page.evaluate(() => (window as any).__buildroom.setStage('inspect'));
  await page.waitForFunction(() => document.querySelectorAll('.tray-list tr').length > 0, null, { timeout: 20000 });
  const before = await issues();
  await page.getByRole('button', { name: 'Preview' }).first().click();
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
