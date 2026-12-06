/** Inspect stage: select a part, type 200 % (uniform), Apply in the tool panel, undo. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const br = (f: string) => page.evaluate(f);
  const size = `(() => { const b = window.__buildroom; const s = b.scene.getState(); const p = Object.values(s.build.parts)[0]; return p.meshId; })()`;
  await br(`(() => { const b = window.__buildroom; b.setStage('inspect'); b.select([Object.keys(b.scene.getState().build.instances)[0]]); })()`);
  const before = await br(size);
  await page.locator('.vp-tools').getByRole('radio', { name: 'Scale part', exact: true }).click();
  const x = page.getByRole('textbox', { name: 'Scale X in percent' }).or(page.getByRole('spinbutton', { name: 'Scale X in percent' })).first();
  await x.fill('200');
  await x.press('Enter');
  await page.waitForFunction(() => /Previewing/.test(document.querySelector('.tool-panel-status')?.textContent ?? ''), null, { timeout: 20000 });
  const bar = await page.locator('.tool-panel-status').textContent();
  const previewBar = await page.locator('.preview-bar').count();
  await page.screenshot({ path: '/tmp/m4-scale-preview.png' });
  await page.locator('.tool-panel').getByRole('button', { name: 'Apply' }).click();
  await page.waitForTimeout(800);
  const after = await br(size);
  const toolOpen = await page.locator('.tool-panel').count();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  // a target size sets the percentage: reopen, type twice the X size, the preview says 200%
  await page.locator('.vp-tools').getByRole('radio', { name: 'Scale part', exact: true }).click();
  const sx = page.getByRole('textbox', { name: 'Size X' }).or(page.getByRole('spinbutton', { name: 'Size X' })).first();
  const sizeX = Number(await sx.inputValue());
  await sx.fill(String(sizeX * 2));
  await sx.press('Enter');
  await page.waitForFunction(() => /200%/.test(document.querySelector('.tool-panel-status')?.textContent ?? ''), null, { timeout: 20000 });
  const bySize = await page.locator('.tool-panel-status').textContent();
  await page.screenshot({ path: '/tmp/m4-scale-size.png' });
  await page.keyboard.press('Escape');
  return { sizeX, bySize, bar, previewBar, toolOpen, changed: before !== after, undone: (await br(size)) === before };
}
