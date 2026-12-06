/**
 * Quiet gizmo: in Move mode a press on the selected part slides it on the plate (one command, undoable), a press
 * on empty space still orbits; a press right next to the pivot (where the old fat pickers sat) orbits too; Esc
 * during a slide puts the part back. In Select mode a drag on the selected part slides it too (CLAUDE.md §8 Direct).
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  const pos = () => q<number[]>(`(() => { const s = window.__buildroom.scene.getState(); const t = s.build.instances[s.selection[0]].transform; return [t[12], t[13], t[14]].map((n) => Math.round(n * 10) / 10); })()`);
  const cam = () => q<number[]>(`(() => { const v = window.__buildroom.viewport(); return v.camera.position.toArray().map((n) => Math.round(n)); })()`);
  const screen = (dz = 0.5) => q<{ x: number; y: number; px: number; py: number }>(`(() => {
    const b = window.__buildroom, v = b.viewport(), i = b.interaction(); v.camera.updateMatrixWorld();
    const bx = i.selectionBox(); const c = bx.getCenter(bx.min.clone()); c.z = bx.min.z + (bx.max.z - bx.min.z) * ${dz};
    const p = bx.min.clone(); p.x = (bx.min.x + bx.max.x) / 2; p.y = (bx.min.y + bx.max.y) / 2;
    const r = v.renderer.domElement.getBoundingClientRect();
    const toPx = (w) => { const s = w.clone().project(v.camera); return [r.left + (s.x + 1) / 2 * r.width, r.top + (1 - s.y) / 2 * r.height]; };
    const [x, y] = toPx(c); const [px, py] = toPx(p); return { x, y, px, py };
  })()`);
  const drag = async (x: number, y: number, dx: number, dy: number, esc = false) => {
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    if (esc) await page.keyboard.press('Escape');
    await page.mouse.up(); await page.waitForTimeout(400);
  };
  await q(`(() => { const b = window.__buildroom; b.setStage('place'); b.select([Object.keys(b.scene.getState().build.instances)[0]]); })()`);
  await page.locator('.viewport canvas').focus();
  await page.keyboard.press('f');
  await page.waitForTimeout(300);
  const out: Record<string, unknown> = {};
  // Select mode: dragging the selected part slides it (one step, undone here so Move starts from the same spot)
  let p0 = await pos(), c0 = await cam(), s = await screen();
  await drag(s.x, s.y, 80, 0);
  out.selectDrag = { moved: JSON.stringify(p0) !== JSON.stringify(await pos()), orbited: JSON.stringify(c0) !== JSON.stringify(await cam()) };
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
  // Move mode: dragging the part slides it on the plate, Z kept
  await page.keyboard.press('f'); await page.keyboard.press('w'); await page.waitForTimeout(300);
  await page.locator('.viewport').screenshot({ path: '/tmp/b2/gizmo-move.png' });
  p0 = await pos(); c0 = await cam(); s = await screen(0.8);
  await drag(s.x, s.y, 60, 20);
  const p1 = await pos();
  // one undo puts it back, redo again
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
  out.undone = JSON.stringify(await pos()) === JSON.stringify(p0);
  await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(300);
  out.slide = { from: p0, to: p1, orbited: JSON.stringify(c0) !== JSON.stringify(await cam()) };
    // Esc during a slide puts it back
  s = await screen(0.8);
  await drag(s.x, s.y, 60, 20, true);
  out.escKept = JSON.stringify(await pos()) === JSON.stringify(p1);
  // Rotate mode: a press on the part away from the rings (the old trackball sphere and view ring covered it) orbits
  await page.keyboard.press('e'); await page.waitForTimeout(300);
  await page.locator('.viewport').screenshot({ path: '/tmp/b2/gizmo-rotate.png' });
  c0 = await cam(); s = await screen(1);
  await drag(s.x, s.y + 4, -60, 0);
  out.awayFromRings = { moved: JSON.stringify(p1) !== JSON.stringify(await pos()), orbited: JSON.stringify(c0) !== JSON.stringify(await cam()) };
  const slid = p1[2] === p0[2] && (Math.abs(p1[0] - p0[0]) > 1 || Math.abs(p1[1] - p0[1]) > 1);
  const ok = (out.selectDrag as { moved: boolean }).moved && !(out.selectDrag as { orbited: boolean }).orbited
    && slid && out.undone && !(out.slide as { orbited: boolean }).orbited && out.escKept
    && !(out.awayFromRings as { moved: boolean }).moved && (out.awayFromRings as { orbited: boolean }).orbited;
  if (!ok) throw new Error(`gizmo: ${JSON.stringify(out)}`);
  return out;
}
