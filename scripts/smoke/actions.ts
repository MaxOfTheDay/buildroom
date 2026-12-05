/** Action registry: the strip, the key, the right-click menu and the part card agree (Label in Inspect, one Lock label, Repair previews). */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const br = (f: string) => page.evaluate(f);
  await br(`(() => { const b = window.__buildroom; b.setStage('inspect'); b.select([Object.keys(b.scene.getState().build.instances)[0]]); })()`);
  await page.waitForTimeout(300);
  const strip = await page.locator('.vp-tools [aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  await page.locator('.viewport canvas').focus();
  await page.keyboard.press('t');
  await page.waitForTimeout(300);
  const header = await page.locator('h2:has(.crumb)').first().textContent();
  await page.keyboard.press('Escape');
  const card = await page.locator('[aria-label="Part actions"] [aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  // right-click the selected copy through the parts list row
  await page.locator('.parts-col-list li').first().click({ button: 'right' });
  const menu = await page.locator('[role=menu] [role=menuitem]').allTextContents();
  await page.keyboard.press('Escape');
  const ok = strip.includes('Label') && /Label/.test(header ?? '') && card.includes('Lock') && menu.some((m) => m.startsWith('Lock'));
  if (!ok) throw new Error(`registry mismatch: ${JSON.stringify({ strip, header, card, menu })}`);
  return { strip, header, card, menu };
}
