/** Settings menu: Blender mouse, inches, Battery; checks the viewport and panels follow and that it persists. */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const out: Record<string, unknown> = {};
  const open = async () => { await page.getByRole('button', { name: 'Settings' }).click(); await page.waitForTimeout(200); };
  await open();
  await page.getByRole('radiogroup', { name: 'Show lengths in' }).getByRole('radio', { name: 'inch' }).click();
  await page.getByRole('radiogroup', { name: 'Viewport quality' }).getByRole('radio', { name: 'Battery' }).click();
  await page.getByRole('combobox', { name: 'Mouse navigation' }).click();
  await page.getByRole('option', { name: 'Blender' }).click();
  await page.waitForTimeout(200);
  out.stored = await q(`localStorage.getItem('buildroom.settings')`);
  out.navigation = await q(`window.__buildroom.viewport().navigation`);
  out.pixelRatio = await q(`window.__buildroom.viewport().renderer.getPixelRatio()`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  const box = (await page.locator('canvas').first().boundingBox())!;
  const cx = box.x + box.width * 0.3, cy = box.y + box.height * 0.3;
  const cam = () => q<number[]>(`window.__buildroom.viewport().camera.position.toArray()`);
  const drag = async (button: 'left' | 'middle', mods: string[] = []) => {
    for (const m of mods) await page.keyboard.down(m);
    await page.mouse.move(cx, cy); await page.mouse.down({ button }); await page.mouse.move(cx + 80, cy + 30, { steps: 6 }); await page.mouse.up({ button });
    for (const m of mods) await page.keyboard.up(m);
    await page.waitForTimeout(200);
  };
  const moved = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 1;
  let c0 = await cam(); await drag('left'); out.leftDragKeepsCamera = !moved(c0, await cam());
  c0 = await cam(); await drag('middle'); out.middleDragOrbits = moved(c0, await cam());
  const t0 = await q<number[]>(`window.__buildroom.viewport().controls.target.toArray()`);
  await drag('middle', ['Shift']);
  out.shiftMiddlePans = moved(t0, await q<number[]>(`window.__buildroom.viewport().controls.target.toArray()`));

  // a part's size shows in inches
  await q(`(() => { const B = window.__buildroom, st = B.scene.getState(); B.select([Object.keys(st.build.instances)[0]]); })()`);
  await page.waitForTimeout(300);
  out.partSize = await page.locator('.part-card .ui-field').filter({ hasText: 'Size' }).first().textContent();
  out.partSizeInInches = /in\b/.test(out.partSize as string ?? '');

  await page.reload();
  await page.waitForTimeout(1500);
  out.afterReload = await q(`window.__buildroom.viewport().navigation + ' ' + window.__buildroom.viewport().renderer.getPixelRatio()`);
  await open();
  return out;
}
