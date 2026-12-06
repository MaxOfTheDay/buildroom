/** Inspect stage: open Cut on one copy (live preview across Z), check no preview bar shows, Enter applies, check the two new parts, undo. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const br = (f: string) => page.evaluate(f);
  await br(`(() => { const b = window.__buildroom; b.setStage('inspect'); b.select(Object.keys(b.scene.getState().build.instances).slice(0, 1)); })()`);
  await page.locator('.vp-tools').getByRole('radio', { name: 'Cut', exact: true }).click();
  await page.waitForFunction(() => /Cuts /.test(document.querySelector('.tool-panel-status')?.textContent ?? ''), null, { timeout: 30000 });
  const bar = await page.locator('.tool-panel-status').textContent();
  const previewBar = await page.locator('.preview-bar').count();
  const pieces = await page.locator('.tool-panel').getByText(/×/).count();
  await page.screenshot({ path: '/tmp/m4-cut-preview.png' });
  await page.locator('canvas').first().focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const names = await br(`Object.values(window.__buildroom.scene.getState().build.parts).map((p) => p.name)`);
  const error = await br(`window.__buildroom.scene.getState().error`);
  await page.screenshot({ path: '/tmp/m4-cut-applied.png' });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  const toolOpen = await page.locator('.tool-panel').count();
  return { bar, previewBar, pieces, toolOpen, names, error, undone: await br(`Object.values(window.__buildroom.scene.getState().build.parts).map((p) => p.name)`) };
}
