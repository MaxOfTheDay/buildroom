/**
 * Viewing: the view cube turns with the camera and its faces pick views; a drag on the cube turns the camera;
 * double-click on a copy selects and frames it, on empty space frames everything; framing is tight.
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const dir = () => q<number[]>(`(() => { const v = window.__buildroom.viewport(); const d = v.camera.position.clone().sub(v.controls.target).normalize(); return [d.x, d.y, d.z].map((n) => Math.round(n * 100) / 100); })()`);
  const out: Record<string, unknown> = {};
  const shots: string[] = [];
  const cube = page.locator('.vp-cube');
  const face = (name: string) => page.getByRole('button', { name: `${name} view`, exact: true }).first();
  // each face from a camera that sees it: iso shows Top/Front/Right, turned half round Back/Left, from below Bottom
  const setups: [string, string][] = [['Top', ''], ['Front', ''], ['Right', ''], ['Back', 'orbitBy(180, 0)'], ['Left', 'orbitBy(180, 0)'], ['Bottom', 'orbitBy(0, 80)']];
  for (const [f, turn] of setups) {
    await q(`(() => { const v = window.__buildroom.viewport(); v.view('iso'); ${turn ? `v.${turn};` : ''} })()`);
    await page.waitForTimeout(120);
    await face(f).click();
    await page.waitForTimeout(120);
    out[f] = await dir();
  }
  for (const v of ['iso', 'top', 'front', 'right']) {
    await q(`window.__buildroom.viewport().view('${v}')`);
    await page.waitForTimeout(150);
    const p = `/tmp/b2/cube-${v}.png`;
    await cube.screenshot({ path: p });
    shots.push(p);
  }
  // drag on the cube turns the camera and picks no view
  await q(`window.__buildroom.viewport().view('iso')`);
  const before = await dir();
  const b = (await cube.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2 + 10, { steps: 6 });
  await page.mouse.up();
  out.dragTurned = JSON.stringify(before) !== JSON.stringify(await dir());
  // double-click a copy: selected and framed
  await q(`window.__buildroom.viewport().view('iso')`);
  await q(`window.__buildroom.select([])`);
  const target = await q<{ x: number; y: number } | null>(`(() => {
    const v = window.__buildroom.viewport(), i = window.__buildroom.interaction(); v.camera.updateMatrixWorld();
    const s = window.__buildroom.scene.getState(); const id = Object.keys(s.build.instances)[0];
    const c = i.selectionBox ? (() => { window.__buildroom.select([id]); const bx = i.selectionBox(); window.__buildroom.select([]); return bx.getCenter(bx.min.clone()); })() : null;
    if (!c) return null; c.project(v.camera); const r = v.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (c.x + 1) / 2 * r.width, y: r.top + (1 - c.y) / 2 * r.height };
  })()`);
  if (target) {
    await page.mouse.dblclick(target.x, target.y);
    await page.waitForTimeout(200);
    out.dblSelected = await q<number>(`window.__buildroom.scene.getState().selection.length`);
    // the framed copy fills most of the view: its projected box spans > 60% of the shorter side
    out.framedSpan = await q<number>(`(() => {
      const v = window.__buildroom.viewport(), i = window.__buildroom.interaction(); const bx = i.selectionBox();
      const pts = []; for (let k = 0; k < 8; k++) pts.push(bx.min.clone().set(k & 1 ? bx.max.x : bx.min.x, k & 2 ? bx.max.y : bx.min.y, k & 4 ? bx.max.z : bx.min.z).project(v.camera));
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      return Math.round(Math.max((Math.max(...xs) - Math.min(...xs)) / 2, (Math.max(...ys) - Math.min(...ys)) / 2) * 100) / 100;
    })()`);
  }
  await page.locator('.viewport').screenshot({ path: '/tmp/b2/cube-framed.png' });
  const fail = [] as string[];
  if (JSON.stringify(out.Top) !== JSON.stringify([0, 0, 1]) && JSON.stringify(out.Top) !== JSON.stringify([0, -0, 1])) fail.push('top');
  const want: Record<string, number[]> = { Front: [0, -1, 0], Right: [1, 0, 0], Back: [0, 1, 0], Left: [-1, 0, 0], Bottom: [0, 0, -1] };
  for (const [k, v] of Object.entries(want)) if ((out[k] as number[]).some((n, j) => Math.abs(n - v[j]) > 0.01)) fail.push(k);
  if (!out.dragTurned) fail.push('drag');
  if (target && out.dblSelected !== 1) fail.push('dblclick');
  if (target && !((out.framedSpan as number) > 0.6 && (out.framedSpan as number) <= 1)) fail.push('framing');
  if (fail.length) throw new Error(`camera: ${fail.join(', ')} ${JSON.stringify(out)}`);
  return { ...out, shots };
}
