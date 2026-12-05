/** Place stage: raise a part's quantity with the + button and the field, lock one copy, lower again. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const br = () => page.evaluate(() => { const s = (window as any).__buildroom.scene.getState(); return { instances: Object.keys(s.build.instances).length, locked: Object.values(s.build.instances).filter((i: any) => i.locked).length, error: s.error }; });
  await page.evaluate(() => (window as any).__buildroom.setStage('place'));
  await page.waitForSelector('.partlist .qty');
  const start = await br();
  await page.locator('.partlist li').first().getByRole('button', { name: /^More/ }).click();
  await page.waitForTimeout(300);
  const plus = await br();
  const field = page.locator('.partlist li').first().locator('input.num');
  await field.fill('6'); await field.press('Enter');
  await page.waitForTimeout(400);
  const six = await br();
  await page.locator('.partlist li').first().locator('.name').click();
  await page.keyboard.press('l');
  await page.waitForTimeout(300);
  const locked = await br();
  await page.screenshot({ path: '/tmp/m3-quantity.png' });
  await field.fill('1'); await field.press('Enter');
  await page.waitForTimeout(400);
  const blocked = await br();
  return { start, plus, six, locked, blocked };
}
