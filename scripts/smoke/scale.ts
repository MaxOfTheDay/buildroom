/** Inspect stage: select a part, preview "From centimetres", apply, undo. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const br = (f: string) => page.evaluate(f);
  const size = `(() => { const b = window.__buildroom; const s = b.scene.getState(); const p = Object.values(s.build.parts)[0]; return p.meshId; })()`;
  await br(`(() => { const b = window.__buildroom; b.setStage('inspect'); b.select([Object.keys(b.scene.getState().build.instances)[0]]); })()`);
  const before = await br(size);
  await page.locator('.vp-parttools').getByRole('button', { name: 'Scale part', exact: true }).click();
  await page.getByRole('button', { name: 'From centimetres' }).click();
  await page.waitForFunction(() => /Previewing/.test(document.querySelector('.preview-bar')?.textContent ?? ''), null, { timeout: 20000 });
  const bar = await page.locator('.preview-bar').textContent();
  await page.screenshot({ path: '/tmp/m4-scale-preview.png' });
  await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).click();
  await page.waitForTimeout(800);
  const after = await br(size);
  const fields = await page.locator('.tool-body').locator('input').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(500);
  return { bar, changed: before !== after, fieldsAfterApply: fields, undone: (await br(size)) === before };
}
