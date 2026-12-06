/**
 * Hover and click answer within a frame or two (docs/design-system.md, "Calm" rule 4): the pointer entering a copy
 * outlines it, while moving and on its first hover, and a click outlines the selection. Counts animation frames from
 * the input to the first drawn frame with the outline, so the software GPU's slow frames don't matter.
 * Run with SMOKE_HASH='?debug' and a few fixture parts dropped.
 */
import type { Page } from 'playwright-core';

/** Frames allowed between a pointer move and its outline: the pick runs in the frame that draws it, plus one spare. */
const HOVER_FRAMES = 2;
/** Frames allowed between a click and its outline (selection goes through the scene store first, one spare). */
const MAX_FRAMES = 3;

export default async function (page: Page) {
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 1, null, { timeout: 20000 });
  await page.evaluate(() => (window as any).__buildroom.select([]));
  await page.waitForTimeout(2500); // idle: outline normals are made ahead of the first hover
  // a rAF counter, and the outlined copies as of the last drawn frame
  await page.evaluate(`(() => {
    window.__raf = 0; const tick = () => { window.__raf++; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    // frames count from the input event itself, not from when the test sent it
    for (const t of ['pointermove', 'pointerup']) addEventListener(t, () => { if (window.__watch === t) window.__from = window.__raf; }, true);
  })()`);
  const box = (await page.locator('.viewport canvas').boundingBox())!;
  const empty = { x: box.x + 8, y: box.y + 8 };
  // screen points of two copies (bottom centre raised a little), and which one a pick there finds
  const targets: { id: string; x: number; y: number }[] = await page.evaluate(() => {
    const b = (window as any).__buildroom, vp = b.viewport(), inter = b.interaction(), s = b.scene.getState();
    const V = vp.camera.position.constructor;
    const r = vp.renderer.domElement.getBoundingClientRect();
    const out: { id: string; x: number; y: number }[] = [];
    for (const inst of Object.values<any>(s.build.instances)) {
      const p = new V(inst.transform[12], inst.transform[13], inst.transform[14] + 3).project(vp.camera);
      const x = r.left + (p.x + 1) / 2 * r.width, y = r.top + (1 - p.y) / 2 * r.height;
      if (inter.pick(x, y) === inst.id) out.push({ id: inst.id, x, y });
    }
    return out;
  });
  if (targets.length < 2) throw new Error(`need two pickable copies, found ${targets.length}`);
  const [a, c] = targets;

  /** Frames from now until the drawn outline count satisfies `ok`. */
  async function framesUntil(act: () => Promise<void>, ok: string, event = 'pointermove') {
    await page.evaluate((e) => { (window as any).__watch = e; }, event);
    await act();
    // the predicate notes the frame it first held in: reading it afterwards would add the round trip
    await page.waitForFunction(`(${ok}) && ((window.__to = window.__raf), true)`, null, { timeout: 5000, polling: 'raf' });
    return page.evaluate(() => (window as any).__to - (window as any).__from);
  }
  const outlined = '(window.__buildroom.viewport().parts.outlinedCount())';

  await page.mouse.move(empty.x, empty.y);
  await page.waitForTimeout(300);
  // first hover of a copy: no worker round trip in the way
  const firstHover = await framesUntil(() => page.mouse.move(a.x, a.y), `${outlined} > 0`);
  // moving from one copy straight onto another, right after a pick: no timer in the way
  const moveOnto = await framesUntil(async () => { await page.mouse.move(a.x + 2, a.y); await page.mouse.move(c.x, c.y); },
    `window.__buildroom.interaction().pick(${c.x}, ${c.y}) === '${c.id}' && ${outlined} > 0 && window.__buildroom.viewport().parts.hovered.has('${c.id}')`);
  const leave = await framesUntil(() => page.mouse.move(empty.x, empty.y), `${outlined} === 0`);
  await page.mouse.move(a.x, a.y);
  await page.waitForTimeout(200);
  const click = await framesUntil(async () => { await page.mouse.down(); await page.mouse.up(); },
    `window.__buildroom.scene.getState().selection.includes('${a.id}') && ${outlined} > 0`, 'pointerup');
  return {
    firstHover, moveOnto, leave, click,
    firstHoverQuick: firstHover <= HOVER_FRAMES, moveOntoQuick: moveOnto <= HOVER_FRAMES, leaveQuick: leave <= HOVER_FRAMES, clickQuick: click <= MAX_FRAMES,
  };
}
