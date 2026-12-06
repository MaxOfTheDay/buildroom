/**
 * Rotate by intent: in Rotate mode the Transform section turns a copy 90° about X (bottom kept); right-click a face →
 * "Lay flat on this face"; Lay flat waits for a click on a face (Esc cancels, the status line says so).
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  await q(`(() => { const b = window.__buildroom; b.setStage('place'); b.select([Object.keys(b.scene.getState().build.instances)[0]]); })()`);
  await page.waitForTimeout(300);
  const canvas = page.locator('.viewport canvas');
  const box = () => q<{ size: number[]; bottom: number; centre: number[] }>(`(() => { const b = window.__buildroom.interaction().selectionBox();
    return { size: ['x', 'y', 'z'].map((k) => Math.round(b.max[k] - b.min[k])), bottom: +b.min.z.toFixed(3), centre: [+((b.min.x + b.max.x) / 2).toFixed(2), +((b.min.y + b.max.y) / 2).toFixed(2)] }; })()`);
  const last = () => q<string>(`window.__buildroom.scene.getState().historyLabels.at(-1)?.label`);
  /** a point on the selection's box (off-centre: the knob's bore runs through its middle) on screen */
  const onPart = () => q<[number, number]>(`(() => { const B = window.__buildroom, vp = B.viewport(), b = B.interaction().selectionBox(), r = vp.renderer.domElement.getBoundingClientRect();
    vp.camera.updateMatrixWorld(); const c = b.getCenter(b.min.clone()); c.x += (b.max.x - b.min.x) * 0.3; c.project(vp.camera); return [r.left + (c.x + 1) / 2 * r.width, r.top + (1 - c.y) / 2 * r.height]; })()`);

  await canvas.focus();
  await page.keyboard.press('e');
  await page.waitForTimeout(300);
  const start = await box();
  await page.getByRole('button', { name: 'Turn 90° about X' }).click();
  await page.waitForTimeout(700);
  const turned = { ...(await box()), label: await last() };

  // front view: the face under the pointer is a side face
  await canvas.focus();
  await page.keyboard.press('1');
  await page.waitForTimeout(400);
  await page.mouse.click(...(await onPart()), { button: 'right' });
  await page.waitForTimeout(300);
  const menuItem = page.getByRole('menuitem', { name: 'Lay flat on this face' });
  const inMenu = await menuItem.count();
  await menuItem.click();
  await page.waitForTimeout(700);
  const menu = { ...(await box()), label: await last() };

  // pick mode: pressed while waiting, Esc cancels, a click on the part lays that face down
  const flat = page.getByRole('button', { name: 'Lay flat' });
  await flat.click();
  await page.waitForTimeout(200);
  const waiting = { pressed: await page.getByRole('button', { name: 'Click a face…' }).getAttribute('aria-pressed'), status: await page.locator('.vp-hint').innerText() };
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const cancelled = { pressed: await flat.getAttribute('aria-pressed'), selected: await q<number>(`window.__buildroom.scene.getState().selection.length`) };
  const before = (await q<number>(`window.__buildroom.scene.getState().historyLabels.length`));
  await flat.click();
  await page.waitForTimeout(200);
  await page.mouse.click(...(await onPart()));
  await page.waitForTimeout(700);
  const picked = { ...(await box()), label: await last(), entries: (await q<number>(`window.__buildroom.scene.getState().historyLabels.length`)) - before, pressed: await flat.getAttribute('aria-pressed') };
  await page.locator('.viewport').screenshot({ path: '/tmp/b2/lay-flat.png' });

  const r = { start, turned, inMenu, menu, waiting, cancelled, picked };
  const ok = turned.label?.startsWith('Turn ') && turned.label.endsWith('90° about X')
    && turned.size[0] === start.size[0] && turned.size[1] === start.size[2] && turned.size[2] === start.size[1]
    && Math.abs(turned.bottom - start.bottom) < 0.01 && Math.abs(turned.centre[0] - start.centre[0]) < 0.05
    && inMenu === 1 && /^Lay .* flat$/.test(menu.label) && Math.abs(menu.bottom - start.bottom) < 0.01
    && waiting.pressed === 'true' && /click the face/.test(waiting.status)
    && cancelled.pressed === 'false' && cancelled.selected === 1
    && picked.entries === 1 && /^Lay .* flat$/.test(picked.label) && picked.pressed === 'false';
  if (!ok) throw new Error(`lay flat: ${JSON.stringify(r)}`);
  return r;
}
