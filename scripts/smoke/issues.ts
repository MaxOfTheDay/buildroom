/** Click the first issue's part name: Issues view, part selected and framed, triangles highlighted. */
import type { Page } from 'playwright-core';
import { openIssues } from './open-issues';
export default async function (page: Page) {
  await openIssues(page);
  await page.locator('.tray-list').locator('[data-slot=issue-row-show]').first().click();
  await page.waitForTimeout(800);
  return page.evaluate(() => ({
    rows: [...document.querySelectorAll('.tray-list [data-slot=issue-list] > li')].map((tr) => tr.textContent),
    viewMode: document.querySelector('[aria-label^="Colour by:"]')?.getAttribute('aria-label'),
    selected: (window as any).__buildroom.scene.getState().selection.length,
  }));
}
