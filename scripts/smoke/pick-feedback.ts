/**
 * Pick tools show what a click will do before it happens (docs/design-system.md "Picking in the view"):
 * Lay flat fills the face that would go down and the pointer chip names it; Esc clears both. Label draws the
 * label under the pointer over a selected copy (lines) with "Click to place" or "Crosses an edge", and nothing
 * over empty space. Run with `--drop` fixture STLs; uses the Cover plate (a flat plate: its big face is stable).
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  const wait = (ms: number) => page.waitForTimeout(ms);
  const chip = () => q<string | null>(`document.querySelector('.pointer-chip')?.textContent ?? null`);
  const marks = () => q<{ region: number; lines: number }>(`window.__buildroom.viewport().pickMarks.shown()`);
  const cursor = () => q<string>(`getComputedStyle(document.querySelector('.viewport canvas')).cursor`);
  await q(`(() => { const b = window.__buildroom; b.setStage('place'); const s = b.scene.getState();
    const i = Object.values(s.build.instances).find((i) => s.build.parts[i.partId].name.startsWith('Cover_plate')) ?? Object.values(s.build.instances)[0]; b.select([i.id]); })()`);
  await wait(300);
  const canvas = page.locator('.viewport canvas');
  await canvas.focus();
  await page.keyboard.press('7'); // top view: the plate's big face points at the camera
  await page.keyboard.press('f');
  await wait(600);
  /** the selection's centre on screen, nudged off the middle (holes) */
  const onPart = () => q<[number, number]>(`(() => { const B = window.__buildroom, vp = B.viewport(), b = B.interaction().selectionBox(), r = vp.renderer.domElement.getBoundingClientRect();
    vp.camera.updateMatrixWorld(); const c = b.getCenter(b.min.clone()); c.x += (b.max.x - b.min.x) * 0.3; c.z = b.max.z; c.project(vp.camera); return [r.left + (c.x + 1) / 2 * r.width, r.top + (1 - c.y) / 2 * r.height]; })()`);
  const hover = async ([x, y]: [number, number]) => { await page.mouse.move(x - 4, y - 4); await page.mouse.move(x, y, { steps: 3 }); await wait(400); };

  // Lay flat: the face under the pointer is filled, the chip says what a click does
  await page.mouse.click(...(await onPart()), { button: 'right' });
  await wait(300);
  const menuMarks = await marks(); // the right-clicked face shows while the menu is open
  await page.keyboard.press('Escape');
  await wait(200);
  await canvas.focus();
  await page.keyboard.press('e'); // Rotate mode: Transform offers Lay flat
  await wait(300);
  await page.getByRole('button', { name: 'Lay flat' }).click();
  await wait(200);
  await hover(await onPart());
  const flat = { chip: await chip(), marks: await marks(), cursor: await cursor() };
  await page.keyboard.press('Escape');
  await wait(300);
  const cleared = { chip: await chip(), marks: await marks() };

  // Label: the label follows the pointer over the selected copy, nothing over empty space
  await canvas.focus();
  await page.keyboard.press('t');
  await wait(1200);
  await hover(await onPart());
  const label = { chip: await chip(), marks: await marks(), cursor: await cursor() };
  const r = await q<{ left: number; top: number }>(`document.querySelector('.viewport canvas').getBoundingClientRect().toJSON()`);
  await hover([r.left + 90, r.top + 120]);
  const empty = { chip: await chip(), marks: await marks() };
  await page.keyboard.press('Escape');

  return {
    menuMarks, flat, cleared, label, empty,
    menuShowsFace: menuMarks.region > 0,
    flatShowsFace: flat.marks.region > 0 && /^(Goes down|May tip over|Rests on an edge|Already down)/.test(flat.chip ?? '') && flat.cursor === 'crosshair',
    escClears: cleared.chip === null && cleared.marks.region === 0,
    labelFollows: label.marks.region > 0 && /^(Click to place|Crosses an edge|Bends too much)/.test(label.chip ?? '') && label.cursor === 'crosshair',
    nothingOverEmpty: empty.chip === null && empty.marks.lines === 0 && empty.marks.region === 0,
  };
}
