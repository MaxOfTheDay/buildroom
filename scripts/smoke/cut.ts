/** Inspect stage: cut the Bracket across Z with preview, apply, check the two new parts, undo. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const br = (f: string) => page.evaluate(f);
  await br(`(() => { const b = window.__buildroom; b.setStage('inspect'); b.select(Object.keys(b.scene.getState().build.instances)); })()`);
  await page.locator('.vp-parttools').getByRole('button', { name: 'Cut', exact: true }).click();
  await page.getByRole('button', { name: 'Preview cut' }).click();
  await page.waitForFunction(() => /Cutting/.test(document.querySelector('.preview-bar')?.textContent ?? ''), null, { timeout: 30000 });
  const bar = await page.locator('.preview-bar').textContent();
  await page.screenshot({ path: '/tmp/m4-cut-preview.png' });
  await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).click();
  await page.waitForTimeout(1500);
  const names = await br(`Object.values(window.__buildroom.scene.getState().build.parts).map((p) => p.name)`);
  const error = await br(`window.__buildroom.scene.getState().error`);
  await page.screenshot({ path: '/tmp/m4-cut-applied.png' });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  return { bar, names, error, undone: await br(`Object.values(window.__buildroom.scene.getState().build.parts).map((p) => p.name)`) };
}
