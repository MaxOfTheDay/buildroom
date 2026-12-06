/**
 * Tooltips open only on pointer hover or keyboard focus: never because a part was selected or because a menu handed
 * focus back to its trigger. Keyboard focus (Tab) still shows them.
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  const open = () => page.evaluate(() => [...document.querySelectorAll('[data-slot=tooltip-content]')].map((e) => e.textContent ?? ''));
  const away = async () => { await page.mouse.move(700, 650); await page.waitForTimeout(500); };
  await page.waitForSelector('.parts-col-list li');
  await page.evaluate(() => (window as any).__buildroom.setStage('place'));
  await page.waitForTimeout(300);

  // select a part from the list, then from the viewport
  await page.locator('.parts-col-list li').first().locator('button.name').click();
  await away();
  out.noTipAfterListSelect = (await open()).length === 0;
  const c = (await page.locator('.viewport canvas').first().boundingBox())!;
  await page.mouse.click(c.x + c.width / 2, c.y + c.height / 2);
  await away();
  out.noTipAfterViewportClick = (await open()).length === 0;

  // choose from a view menu with the pointer: focus returns to its trigger, the tooltip must not open
  await page.getByRole('button', { name: /^Colour by/ }).click();
  await page.waitForTimeout(300);
  await page.getByRole('menuitemradio', { name: /Wall thickness/ }).click();
  await away();
  out.noTipAfterMenuChoice = (await open()).length === 0;
  await page.locator('.parts-col-list li').nth(1).locator('button.name').click();
  await away();
  out.noTipAfterSecondSelect = (await open()).length === 0;

  // keyboard focus still shows the tooltip
  await page.getByRole('button', { name: /^Colour by/ }).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(600);
  out.tipOnKeyboardFocus = (await open()).some((t) => t.startsWith('Colour by'));
  return out;
}
