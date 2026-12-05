/**
 * Real-input check of picking with one copy in front of another: a click takes the front one, Alt+click the one
 * behind (and wraps), and a heatmap left behind by Wall thickness is never picked after copies move.
 * SMOKE_HASH='?debug&noautosave' SMOKE_STEPS=$PWD/scripts/smoke/picking.ts npx tsx scripts/smoke.ts /tmp/p.png --drop test/fixtures/Knob.stl
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const sel = () => q<string>(`window.__buildroom.scene.getState().selection.map((id) => window.__front === id ? 'front' : window.__back === id ? 'back' : id).join()`);
  // two copies on the camera's line of sight, 60 mm apart, the first in front
  const spot = await q<[number, number]>(`(async () => {
    const B = window.__buildroom, vp = B.viewport();
    const a = Object.keys(B.scene.getState().build.instances)[0];
    B.select([a]);
    await B.run('instances.duplicate');
    const s = B.scene.getState(), b = Object.keys(s.build.instances).find((i) => i !== a);
    const cam = vp.camera, V = cam.position.constructor;
    const dir = new V(0, 1, 0); // front view looks along +Y
    const base = s.build.instances[a].transform;
    const put = (d) => { const t = Array.from(base); t[12] = 0 + dir.x * d; t[13] = 0 + dir.y * d; t[14] = base[14]; return t; };
    await B.run('instances.move', { transforms: { [a]: put(-30), [b]: put(30) } });
    window.__front = a; window.__back = b;
    B.select([]);
    vp.view('front', B.interaction().allBox()); // level view on the copies: the one behind sits on the same line of sight
    await new Promise((r) => setTimeout(r, 300));
    const bc = new V(); const fb = (() => { B.select([a]); const bx = B.interaction().selectionBox(); B.select([]); return bx; })(); fb.getCenter(bc); const p = bc.project(cam), r = vp.renderer.domElement.getBoundingClientRect();
    return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height];
  })()`);
  const out: Record<string, unknown> = {};
  await page.mouse.click(...spot);
  await page.waitForTimeout(150);
  out.clickFront = await sel();
  await page.keyboard.down('Alt');
  await page.mouse.click(...spot);
  await page.waitForTimeout(150);
  out.altClickBehind = await sel();
  await page.mouse.click(...spot);
  await page.keyboard.up('Alt');
  await page.waitForTimeout(150);
  out.altClickWraps = await sel();

  // Wall thickness draws a heatmap mesh; after switching back and moving the front copy away, its old spot
  // must pick the copy behind, not the hidden heatmap's stale copy
  await q(`window.__buildroom.issues.setState({ colour: 'thickness' })`);
  await page.waitForTimeout(4000);
  await q(`window.__buildroom.issues.setState({ colour: 'plain' })`);
  await page.waitForTimeout(300);
  await q(`(async () => { const B = window.__buildroom, a = window.__front; const t = Array.from(B.scene.getState().build.instances[a].transform); t[12] += 150; await B.run('instances.move', { transforms: { [a]: t } }); })()`);
  await page.waitForTimeout(400);
  await page.mouse.click(...spot);
  await page.waitForTimeout(150);
  out.afterHeatmapPicksBehind = await sel();
  return out;
}
