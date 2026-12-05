/** Place stage: set a part's copies on the part card (field and ↑), lock one copy, lower again. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const br = () => page.evaluate(() => { const s = (window as any).__buildroom.scene.getState(); return { instances: Object.keys(s.build.instances).length, locked: Object.values(s.build.instances).filter((i: any) => i.locked).length, error: s.error }; });
  await page.evaluate(() => (window as any).__buildroom.setStage('place'));
  await page.waitForSelector('.parts-col-list li');
  const row = page.locator('.parts-col-list li').first();
  await row.locator('.name').click();
  const field = page.getByRole('textbox', { name: 'Copies' });
  const start = await br();
  await field.focus(); await field.press('ArrowUp'); // ↑ steps and commits
  await page.waitForTimeout(300);
  const plus = await br();
  await field.fill('6'); await field.press('Enter');
  await page.waitForTimeout(400);
  const six = await br();
  await row.locator('.name').click();
  await page.locator('.viewport canvas').first().focus();
  await page.keyboard.press('l');
  await page.waitForTimeout(300);
  const locked = await br();
  await page.screenshot({ path: '/tmp/m3-quantity.png' });
  await field.fill('1'); await field.press('Enter');
  await page.waitForTimeout(400);
  const blocked = await br();
  return { start, plus, six, locked, blocked };
}
