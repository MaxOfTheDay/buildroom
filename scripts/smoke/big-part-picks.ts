/**
 * Label on a big part (1M triangles) stays responsive: while the part's picking BVH is still being built, hovering
 * with Label open tests the coarsest detail level (no exact-surface ghost yet, only the chip), and once the BVH is
 * ready the ghost is drawn. Before the fix, every pointer move probed ~70 rays through all 1M triangles
 * (~100 ms each), freezing the app for seconds per move. Then the other picks on the same part: a press that
 * slides a selected copy (it used three's raycast over every triangle, ~70 ms per press) and hover in Colour by ›
 * Wall thickness (the heatmap was picked the same way on every pointer move). Run without --drop: the part is
 * generated in the page.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  // every picking BVH gets built (builds used to run side by side, and all but the first failed for good)
  const bvhFailed: string[] = [];
  page.on('console', (m) => { if (/picking BVH build failed/.test(m.text())) bvhFailed.push(m.text()); });
  await page.waitForFunction(() => !!(window as unknown as { __buildroom?: { viewport(): unknown } }).__buildroom?.viewport(), null, { timeout: 30000 });
  // the interaction benchmark's bumpy ring, as a binary STL dropped into the window
  await q(`(() => {
    const nu = 1000, nv = 500, R = 60, r0 = 22, P = new Float32Array(nu * nv * 3);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const u = 2 * Math.PI * i / nu, w = 2 * Math.PI * j / nv, r = r0 * (1 + 0.08 * Math.sin(7 * u) * Math.cos(5 * w)), k = (i * nv + j) * 3;
      P[k] = (R + r * Math.cos(w)) * Math.cos(u); P[k + 1] = (R + r * Math.cos(w)) * Math.sin(u); P[k + 2] = r * Math.sin(w) + r0 * 1.2; }
    const n = nu * nv * 2, buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf); dv.setUint32(80, n, true); let o = 84;
    const put = (a, b, c) => { o += 12; for (const v of [a, b, c]) { dv.setFloat32(o, P[v * 3], true); dv.setFloat32(o + 4, P[v * 3 + 1], true); dv.setFloat32(o + 8, P[v * 3 + 2], true); o += 12; } o += 2; };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * nv + j, b = ((i + 1) % nu) * nv + j, c = ((i + 1) % nu) * nv + (j + 1) % nv, d = i * nv + (j + 1) % nv; put(a, b, c); put(a, c, d); }
    const dt = new DataTransfer(); dt.items.add(new File([buf], 'Big_ring.stl'));
    (document.querySelector('.viewport') ?? document.body).dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
  })()`);
  await page.waitForFunction(() => Object.keys((window as unknown as { __buildroom: { scene: { getState(): { build: { instances: object } } } } }).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 120000 });
  await q(`(() => { const b = window.__buildroom; b.setStage('place'); b.select(Object.keys(b.scene.getState().build.instances)); })()`);
  await page.locator('.viewport canvas').focus();
  await page.keyboard.press('t');
  await page.locator('.tool-panel').waitFor({ timeout: 15000 });
  // a point on the ring, in page pixels (found with quick hover picks, which test the coarsest level meanwhile)
  const at = await q<{ x: number; y: number } | undefined>(`(() => { const inter = window.__buildroom.interaction(), r = window.__buildroom.viewport().renderer.domElement.getBoundingClientRect();
    for (let fy = 0.5; fy < 0.9; fy += 0.04) for (let fx = 0.3; fx < 0.7; fx += 0.04) { const x = r.left + fx * r.width, y = r.top + fy * r.height; if (inter.pickFace(x, y, true)) return { x, y }; }
    return undefined; })()`);
  if (!at) throw new Error('no point on the part');
  const id = await q<string>(`Object.keys(window.__buildroom.scene.getState().build.instances)[0]`);
  // while the BVH builds: hover picks stay quick and probe nothing
  const early = await q<{ ready: boolean; ms: number; hit: boolean; rayMs?: number }>(`(() => { const b = window.__buildroom, inter = b.interaction(), i = b.scene.getState().build.instances['${id}'];
    const ready = !!b.viewport().parts.ownSurface('${id}'); let t = performance.now(), hit = false;
    for (let k = 0; k < 5; k++) hit = !!inter.pickFace(${at.x}, ${at.y}, true) || hit;
    const ms = (performance.now() - t) / 5;
    // a probe offered meanwhile must be the quick one (the ghost casts ~70 rays per pointer move)
    const probe = inter.surfaceProbe('${id}', i.transform); if (!probe) return { ready, ms, hit };
    t = performance.now(); for (let k = 0; k < 5; k++) probe([0, -90, 26], [0, 1, 0]);
    return { ready, ms, hit, rayMs: (performance.now() - t) / 5 }; })()`);
  if (!early.ready && early.ms > 40) throw new Error(`hover pick took ${early.ms.toFixed(0)} ms while the BVH builds`);
  if ((early.rayMs ?? 0) > 5) throw new Error(`a surface ray took ${early.rayMs!.toFixed(0)} ms while the BVH builds`);
  // once ready: a move over the part draws the ghost
  await page.waitForFunction((i) => !!(window as unknown as { __buildroom: { interaction(): { surfaceProbe(id: string): unknown } } }).__buildroom.interaction().surfaceProbe(i), id, { timeout: 60000, polling: 250 });
  const shown = () => q<number>(`window.__buildroom.viewport().pickMarks.shown().region`);
  let region = 0;
  for (let k = 0; k < 20 && !region; k++) { await page.mouse.move(at.x + (k % 5) - 2, at.y + Math.floor(k / 5) - 2); await page.waitForTimeout(250); region = await shown(); }
  if (!region) throw new Error(`no ghost once the BVH was ready: ${await q<string>(`JSON.stringify({ tool: !!document.querySelector('.tool-panel'), aim: document.querySelector('.viewport')?.hasAttribute('data-label-aim'), face: window.__buildroom.interaction().pickFace(${at.x}, ${at.y}), sel: window.__buildroom.scene.getState().selection })`)}`);
  // the full detail levels replace the quick one (the part is drawn again from new geometries): the BVH carries over
  await page.waitForFunction(() => [...(window as unknown as { __buildroom: { viewport(): { parts: { draws: Map<string, { gpu: { lods: unknown[] } }> } } } }).__buildroom.viewport().parts.draws.values()].every((d) => d.gpu.lods.length >= 3), null, { timeout: 120000, polling: 250 });
  if (!(await q<boolean>(`!!window.__buildroom.interaction().surfaceProbe('${id}')`))) throw new Error('the surface probe went away when the full detail levels arrived');
  const late = await q<number>(`(() => { const inter = window.__buildroom.interaction(), probe = inter.surfaceProbe('${id}'); const t = performance.now();
    for (let k = 0; k < 70; k++) probe([0, -90, 26], [0, 1, 0]); return performance.now() - t; })()`);
  if (late > 50) throw new Error(`70 surface rays took ${late.toFixed(0)} ms with the BVH`);
  // a press on the selected copy (slide in Select mode): the grab point goes through the BVH
  await page.locator('.tool-panel').getByRole('button', { name: 'Cancel' }).click();
  const slide = await q<number>(`(() => { const inter = window.__buildroom.interaction(), t = performance.now();
    for (let k = 0; k < 5; k++) inter.pickFace(${at.x}, ${at.y}); return (performance.now() - t) / 5; })()`);
  const t0 = Date.now();
  await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x + 20, at.y, { steps: 4 }); await page.mouse.up();
  const pressMs = Date.now() - t0;
  const moved = await q<boolean>(`window.__buildroom.scene.getState().build.instances['${id}'].transform[12] !== 0`);
  if (!moved) throw new Error('the slide did not move the copy');
  // Colour by › Wall thickness: hover picks go through the full level's BVH, not every triangle
  await page.getByRole('button', { name: /Colour by/ }).first().click();
  await page.getByRole('menuitemradio', { name: /Wall thickness/ }).click();
  await page.waitForFunction(() => [...(window as unknown as { __buildroom: { viewport(): { parts: { draws: Map<string, { heat?: { visible: boolean } }> } } } }).__buildroom.viewport().parts.draws.values()].some((d) => d.heat?.visible), null, { timeout: 180000, polling: 500 });
  const heat = await q<{ ms: number; hit: boolean }>(`(() => { const inter = window.__buildroom.interaction();
    let hit = false; const t = performance.now();
    for (let k = 0; k < 5; k++) hit = !!inter.pick(${at.x + 20}, ${at.y}, true) || hit;
    return { ms: (performance.now() - t) / 5, hit }; })()`);
  if (!heat.hit) throw new Error('nothing picked on the heatmap');
  if (heat.ms > 20) throw new Error(`a hover pick on the heatmap took ${heat.ms.toFixed(0)} ms`);
  if (bvhFailed.length) throw new Error(`picking BVH builds failed: ${bvhFailed[0]}`);
  return { slidePickMs: +slide.toFixed(1), slidePressMs: pressMs, heatHoverMs: +heat.ms.toFixed(1), early: { ...early, ms: +early.ms.toFixed(1), rayMs: early.rayMs && +early.rayMs.toFixed(1) }, ghostRays70ms: +late.toFixed(1) };
}
