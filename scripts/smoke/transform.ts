/** Real-input check of selection, gizmo drag (one Move entry), undo, Ctrl+D and Delete. */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const setup = await q<{ id: string; part: [number, number]; origin: [number, number]; axisDir: [number, number]; x0: number }>(`(() => {
    const B = window.__buildroom, vp = B.viewport(), st = B.scene.getState();
    B.select([]);
    const id = Object.keys(st.build.instances).find((i) => st.build.parts[st.build.instances[i].partId].name === 'Housing_top');
    const T = st.build.instances[id].transform, V = vp.camera.position.constructor, r = vp.renderer.domElement.getBoundingClientRect();
    const proj = (x, y, z) => { const v = new V(x, y, z).project(vp.camera); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; };
    const o = proj(T[12], T[13], T[14]), a = proj(T[12] + 10, T[13], T[14]);
    return { id, part: proj(T[12], T[13], T[14] + 10), origin: o, axisDir: [a[0] - o[0], a[1] - o[1]], x0: T[12] };
  })()`);
  const out: Record<string, unknown> = {};
  await page.mouse.click(...setup.part);
  await page.waitForTimeout(300);
  out.selected = await q(`window.__buildroom.scene.getState().selection.join()`) === setup.id;
  out.noGizmoInSelect = await q(`!window.__buildroom.interaction().gizmo.object`);
  // Select is the default mode: W turns the move gizmo on, through the part strip's mode
  await page.keyboard.press('w');
  await page.waitForTimeout(200);
  out.positionShown = await page.locator('.inspector').getByText('Position').count() > 0;
  // find the X arrow by hovering along the projected X axis
  const L = Math.hypot(...setup.axisDir);
  let grab: [number, number] | undefined;
  for (let s = 5; s < 220 && !grab; s += 3) {
    const p: [number, number] = [setup.origin[0] + setup.axisDir[0] / L * s, setup.origin[1] + setup.axisDir[1] / L * s];
    await page.mouse.move(...p);
    if (await q(`window.__buildroom.interaction().gizmo.axis`) === 'X') grab = p;
  }
  out.arrowFound = !!grab;
  if (!grab) return out;
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(grab[0] + setup.axisDir[0] / L * 8 * i, grab[1] + setup.axisDir[1] / L * 8 * i); await page.waitForTimeout(20); }
  out.pixelRatioWhileDragging = await q(`window.__buildroom.viewport().stats.pixelRatio`);
  await page.mouse.up();
  await page.waitForTimeout(500);
  const after = await q<{ dx: number; dy: number; labels: string[] }>(`(() => { const s = window.__buildroom.scene.getState(); const T = s.build.instances['${setup.id}'].transform; return { dx: T[12] - ${setup.x0}, dy: T[13], labels: s.historyLabels.map((h) => h.label) }; })()`);
  out.movedX = +after.dx.toFixed(1);
  out.lastHistory = after.labels.slice(-2);
  await page.keyboard.press('Control+z');
  out.undoneX = await q(`window.__buildroom.scene.getState().build.instances['${setup.id}'].transform[12]`) === setup.x0;
  await page.keyboard.press('Control+d');
  await page.waitForTimeout(300);
  out.afterDuplicate = await q(`Object.keys(window.__buildroom.scene.getState().build.instances).length`);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(300);
  out.afterDelete = await q(`Object.keys(window.__buildroom.scene.getState().build.instances).length`);
  await page.keyboard.press('e');
  out.modeAfterE = await q(`window.__buildroom.interaction().mode`);
  return out;
}
