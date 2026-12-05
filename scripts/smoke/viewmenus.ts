/** Display and Colour by menus: each shows its current choice; Height colours by Z with a legend. */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  const label = (p: string) => page.locator(`[aria-label^="${p}:"]`).getAttribute('aria-label');
  out.start = [await label('Display'), await label('Colour by')];
  await page.locator('[aria-label^="Colour by:"]').click();
  out.sources = await page.locator('[role=menu][aria-label="Colour by"] [role=menuitemradio]').allTextContents();
  await page.getByRole('menuitemradio', { name: 'Height' }).click();
  await page.waitForTimeout(500);
  out.legend = await page.locator('.vp-legend').textContent();
  await page.screenshot({ path: process.env.SMOKE_SHOT_HEIGHT ?? '/tmp/height.png' });
  await page.locator('[aria-label^="Display:"]').click();
  await page.getByRole('menuitemradio', { name: 'X-ray' }).click();
  await page.waitForTimeout(300);
  out.after = [await label('Display'), await label('Colour by')];
  out.look = await page.evaluate(`window.__buildroom.issues?.getState?.().draw ?? null`);
  return out;
}
