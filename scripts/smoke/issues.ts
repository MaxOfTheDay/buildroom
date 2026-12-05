/** Click "Show" on the first issue: Issues view, part selected and framed, triangles highlighted. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  await page.waitForFunction(() => document.querySelectorAll('.tray-list tr').length > 0, null, { timeout: 20000 });
  await page.locator('.tray-list button.link').first().click();
  await page.waitForTimeout(800);
  return page.evaluate(() => ({
    rows: [...document.querySelectorAll('.tray-list tr')].map((tr) => tr.textContent),
    viewMode: document.querySelector('[aria-label="View mode"] [aria-pressed="true"]')?.textContent,
    selected: (window as any).__buildroom.scene.getState().selection.length,
  }));
}
