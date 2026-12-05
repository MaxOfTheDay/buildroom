/** Place stage: raise a part's quantity in the parts column with the + button and the field, lock one copy, lower again. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const br = () => page.evaluate(() => { const s = (window as any).__buildroom.scene.getState(); return { instances: Object.keys(s.build.instances).length, locked: Object.values(s.build.instances).filter((i: any) => i.locked).length, error: s.error }; });
  await page.evaluate(() => (window as any).__buildroom.setStage('place'));
  await page.waitForSelector('.parts-col-list li');
  const row = page.locator('.parts-col-list li').first();
  await row.hover(); // the stepper shows on hover
  const start = await br();
  await row.getByRole('button', { name: /^More/ }).click();
  await page.waitForTimeout(300);
  const plus = await br();
  const field = row.locator('input');
  await field.fill('6'); await field.press('Enter');
  await page.waitForTimeout(400);
  const six = await br();
  await row.locator('.name').click();
  await page.keyboard.press('l');
  await page.waitForTimeout(300);
  const locked = await br();
  await page.screenshot({ path: '/tmp/m3-quantity.png' });
  await row.hover();
  await field.fill('1'); await field.press('Enter');
  await page.waitForTimeout(400);
  const blocked = await br();
  return { start, plus, six, locked, blocked };
}
