/** Command palette: Ctrl+K opens it, typing filters, Enter runs; machines show only when searching. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const st = () => page.evaluate(() => { const s = (window as any).__buildroom.scene.getState(); return { stage: s.stage, n: Object.keys(s.build.instances).length, machine: s.build.machineId, preview: s.preview?.label }; });
  await page.mouse.click(600, 400);
  await page.keyboard.press('Control+K');
  await page.waitForSelector('[cmdk-input]');
  const groups = await page.locator('[cmdk-group-heading]').allTextContents();
  await page.screenshot({ path: '/tmp/m5-palette.png' });
  await page.keyboard.type('go to place');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  const afterStage = await st();
  await page.keyboard.press('Control+K');
  await page.keyboard.type('select all');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+K');
  await page.keyboard.type('duplicate');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  const afterDup = await st();
  await page.keyboard.press('Control+K');
  await page.keyboard.type('fuse');
  await page.screenshot({ path: '/tmp/m5-palette-machine.png' });
  const machineItems = await page.locator('[cmdk-item]').allTextContents();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Search commands/ }).click();
  await page.keyboard.type('auto-nest');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const afterNest = await st();
  return { groups, afterStage, afterDup, machineItems: machineItems.slice(0, 4), afterNest };
}
