/**
 * Label: click to place. With the Label tool open, a click on the selected copy (front view) puts the label where
 * it was clicked: the side buttons clear, the preview follows, Apply stores a front-facing normal; picking a side
 * goes back to it. A click on empty space still deselects (and closes the tool).
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  await q(`(() => { const b = window.__buildroom; b.setStage('place'); b.select([Object.keys(b.scene.getState().build.instances)[0]]); })()`);
  await page.waitForTimeout(300);
  const canvas = page.locator('.viewport canvas');
  const onPart = () => q<[number, number]>(`(() => { const B = window.__buildroom, vp = B.viewport(), b = B.interaction().selectionBox(), r = vp.renderer.domElement.getBoundingClientRect();
    vp.camera.updateMatrixWorld(); const c = b.getCenter(b.min.clone()); c.x += (b.max.x - b.min.x) * 0.3; c.project(vp.camera); return [r.left + (c.x + 1) / 2 * r.width, r.top + (1 - c.y) / 2 * r.height]; })()`);
  await canvas.focus();
  await page.keyboard.press('1'); // front view: the face under the pointer faces −Y
  await page.keyboard.press('t');
  await page.waitForFunction(() => /Labelling/.test(document.querySelector('.tool-panel-status')?.textContent ?? ''), null, { timeout: 30000 });
  const pressedBefore = await page.locator('[aria-labelledby="label-side"] [data-state="on"]').count();
  await page.mouse.click(...(await onPart()));
  await page.waitForFunction(() => /clicked/.test(document.querySelector('.tool-panel')?.textContent ?? ''), null, { timeout: 10000 });
  await page.waitForFunction(() => /Labelling/.test(document.querySelector('.tool-panel-status')?.textContent ?? ''), null, { timeout: 30000 });
  const pressedAfter = await page.locator('[aria-labelledby="label-side"] [data-state="on"]').count();
  const selected = await q<number>(`window.__buildroom.scene.getState().selection.length`);
  await page.screenshot({ path: '/tmp/label-spot.png' });
  await page.locator('.tool-panel').getByRole('button', { name: 'Apply' }).click();
  await page.waitForTimeout(800);
  const normal = await q<number[]>(`Object.values(window.__buildroom.scene.getState().build.instances)[0].label?.placement.normal.map((v) => +v.toFixed(2))`);
  if (!normal || normal[1] > -0.9) throw new Error(`label not on the clicked front face: ${normal}`);
  if (pressedAfter !== 0 || pressedBefore !== 1 || selected !== 1) throw new Error(`side ${pressedBefore}→${pressedAfter}, selection ${selected}`);
  return { pressedBefore, pressedAfter, selected, normal };
}
