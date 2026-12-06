/**
 * The part menu opens without a mouse (health review S7): the Menu key / Shift+F10 on the focused canvas opens it
 * at the selection; on a parts-list row, below the row. Run with SMOKE_HASH='?debug' and fixture parts.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 20000 });
  await page.waitForTimeout(1000);
  await page.evaluate(() => { const x = (window as any).__buildroom; x.setStage('place'); x.select([Object.keys(x.scene.getState().build.instances)[0]]); });
  const canvas = page.locator('.viewport canvas');
  await canvas.focus();
  await page.keyboard.press('Shift+F10'); // Chrome sends contextmenu (button 0, no pointer) to the focused element
  const menu = page.getByRole('menu', { name: 'Actions for the selection' });
  await menu.waitFor({ state: 'visible', timeout: 3000 });
  const items = await menu.getByRole('menuitem').allTextContents();
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden', timeout: 3000 });

  const row = page.locator('.parts-col-list li').first();
  await row.locator('button').first().focus();
  await page.keyboard.press('Shift+F10');
  await menu.waitFor({ state: 'visible', timeout: 3000 });
  const rb = (await row.boundingBox())!, mb = (await menu.boundingBox())!;
  if (mb.y < rb.y) throw new Error(`row menu opened above its row (menu y ${mb.y}, row y ${rb.y})`);
  await page.keyboard.press('Escape');
  return { canvasMenu: items.length };
}
