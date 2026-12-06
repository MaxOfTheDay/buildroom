/**
 * Part tools show what they define in the view (docs/design-system.md "Picking in the view"): Cut draws its plane
 * with a handle whose drag moves the plane and the cut; keeping one side ghosts the piece that goes. Scale part keeps
 * the copies' size before the change as boxes with a now → after chip. A preview out of view says so and Show (F)
 * frames it. Dragging a copy in Move mode shows the distance and the snap step next to the pointer.
 * Run with `--drop` fixture STLs; uses the Cover plate (SMOKE_PART=<name prefix> for another; SHOTS=<dir> saves screenshots).
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  const wait = (ms: number) => page.waitForTimeout(ms);
  /** SHOTS=<dir>: screenshots of each state, for the PR */
  const shot = async (name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
  const chip = () => q<string | null>(`document.querySelector('.pointer-chip')?.textContent ?? null`);
  const marks = () => q<{ plane: boolean; hot: boolean; ghost: number; boxes: number }>(`window.__buildroom.viewport().toolMarks.shown()`);
  const offscreen = () => q<string | null>(`document.querySelector('.preview-offscreen')?.dataset.offscreen ?? null`);
  await q(`(() => { const b = window.__buildroom; b.setStage('place'); const s = b.scene.getState();
    const i = Object.values(s.build.instances).find((i) => s.build.parts[i.partId].name.startsWith('${process.env.SMOKE_PART ?? 'Cover_plate'}')) ?? Object.values(s.build.instances)[0]; b.select([i.id]); })()`);
  await wait(300);
  const canvas = page.locator('.viewport canvas');
  await canvas.focus();
  await page.keyboard.press('0');
  await page.keyboard.press('f');
  await wait(500);

  // Cut: plane + handle; dragging the knob moves the plane, then the cut follows
  await page.keyboard.press('c');
  await wait(1500);
  const cutOpen = { marks: await marks(), tag: await q<string | null>(`document.querySelector('[data-cut-handle] .tag')?.textContent ?? null`) };
  const knob = page.locator('[data-cut-handle] .knob');
  const kb = await knob.boundingBox();
  let cutDrag = { during: cutOpen.marks, tag: cutOpen.tag as string | null, field: '' };
  if (kb) {
    await page.mouse.move(kb.x + kb.width / 2, kb.y + kb.height / 2);
    await page.mouse.down();
    await page.mouse.move(kb.x + kb.width / 2, kb.y - 8, { steps: 4 });
    const during = await marks();
    await shot('1-cut-drag');
    await page.mouse.up();
    await wait(1200);
    cutDrag = { during, tag: await q<string | null>(`document.querySelector('[data-cut-handle] .tag')?.textContent ?? null`), field: await page.getByRole('textbox', { name: /Cut plane position/ }).inputValue().catch(() => '') };
  }
  await page.getByRole('radio', { name: 'Bottom' }).click();
  await wait(1500);
  const keepBottom = await marks();
  await shot('2-cut-keep-bottom');
  await page.keyboard.press('Escape');
  await wait(400);
  const cutClosed = await marks();

  // Scale part: boxes before + now → after chip; out of view → Show (F)
  await canvas.focus();
  await page.keyboard.press('r');
  await wait(400);
  const pct = page.getByRole('textbox', { name: 'Scale X in percent' });
  await pct.fill('150');
  await pct.press('Tab');
  await wait(1500);
  const scale = { marks: await marks(), chip: await chip(), offscreen: await offscreen() };
  await shot('3-scale-trace');
  // look somewhere else: the preview is now out of view
  await q(`(() => { const B = window.__buildroom, b = B.interaction().selectionBox().clone(); const d = b.max.clone().sub(b.min); b.translate(d.set(4000, 4000, 0)); B.viewport().frameBox(b); })()`);
  await wait(500);
  const away = await offscreen();
  await shot('4-scale-offscreen');
  await canvas.focus();
  await page.keyboard.press('f');
  await wait(600);
  const back = await offscreen();
  await page.keyboard.press('Escape');
  await wait(400);

  // Move: drag the copy itself with Ctrl, the chip reads the distance in 10 mm steps
  await canvas.focus();
  await page.keyboard.press('w');
  await wait(300);
  const c = await q<[number, number]>(`(() => { const B = window.__buildroom, vp = B.viewport(), b = B.interaction().selectionBox(), r = vp.renderer.domElement.getBoundingClientRect();
    vp.camera.updateMatrixWorld(); const p = b.getCenter(b.min.clone()); p.x += (b.max.x - b.min.x) * 0.3; p.z = b.max.z; p.project(vp.camera); return [r.left + (p.x + 1) / 2 * r.width, r.top + (1 - p.y) / 2 * r.height]; })()`);
  await page.mouse.move(c[0], c[1]);
  await page.keyboard.down('Control');
  await page.mouse.down();
  await page.mouse.move(c[0] + 60, c[1] + 10, { steps: 8 });
  await wait(200);
  const moving = await chip();
  await shot('5-move-readout');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.keyboard.up('Control');
  await wait(300);
  const afterMove = await chip();

  return {
    cutOpen, cutDrag, keepBottom, cutClosed, scale, away, back, moving, afterMove,
    cutPlaneShown: cutOpen.marks.plane && (cutOpen.tag ?? '').startsWith('Z '),
    cutHandleDrags: cutDrag.during.hot && cutDrag.tag !== cutOpen.tag,
    keepGhosts: keepBottom.ghost > 0,
    cutClears: !cutClosed.plane && cutClosed.ghost === 0,
    scaleTrace: scale.marks.boxes > 0 && /^Now .*→/.test(scale.chip ?? ''),
    offscreenShow: away !== null && back === null,
    moveReadout: /ΔX .*ΔY .*10 mm steps/.test(moving ?? '') && afterMove === null,
  };
}
