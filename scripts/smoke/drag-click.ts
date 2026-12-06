/**
 * Real-input check of presses (src/ui/pointer-drag.ts): a drag is never a click, Esc/blur cancel cleanly,
 * a press that closes a menu selects nothing, middle drag pans, nothing gets text-selected, nothing stays stuck.
 * SMOKE_HASH='?debug' SMOKE_STEPS=$PWD/scripts/smoke/drag-click.ts npx tsx scripts/smoke.ts /tmp/d.png --drop test/fixtures/Knob.stl (any single part)
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const sel = () => q<string>(`window.__buildroom.scene.getState().selection.join()`);
  const stuck = () => q<boolean>(`document.documentElement.classList.contains('dragging') || !window.__buildroom.viewport().controls.enabled`);
  const cam = () => q<string>(`window.__buildroom.viewport().camera.position.toArray().map((v) => v.toFixed(1)).join()`);
  type Setup = { id: string; part: [number, number]; origin: [number, number]; axisDir: [number, number]; x0: number; empty: [number, number] };
  // where the first copy is on screen now: measured again after steps that move the camera (the middle pan)
  const measure = (clear: boolean) => q<Setup>(`(() => {
    const B = window.__buildroom, vp = B.viewport(), st = B.scene.getState();
    if (${clear}) B.select([]);
    const id = Object.keys(st.build.instances)[0];
    const T = st.build.instances[id].transform, V = vp.camera.position.constructor, r = vp.renderer.domElement.getBoundingClientRect();
    const proj = (x, y, z) => { const v = new V(x, y, z).project(vp.camera); return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height]; };
    const o = proj(T[12], T[13], T[14]), a = proj(T[12] + 10, T[13], T[14]);
    return { id, part: proj(T[12], T[13], T[14] + 10), origin: o, axisDir: [a[0] - o[0], a[1] - o[1]], x0: T[12], empty: [r.left + 30, r.top + r.height - 60] };
  })()`);
  let setup = await measure(true);
  const out: Record<string, unknown> = {};
  let [px, py] = setup.part;

  // 1. an orbit that comes back to where it started is not a click
  await page.mouse.move(px, py);
  await page.mouse.down();
  for (const d of [20, 60, 20, 0]) { await page.mouse.move(px + d, py); await page.waitForTimeout(20); }
  await page.mouse.up();
  out.orbitBackNoSelect = (await sel()) === '';

  // 2. a plain click still selects
  await page.mouse.click(px, py);
  await page.waitForTimeout(200);
  out.clickSelects = (await sel()) === setup.id;

  // 3. middle drag pans and selects nothing on release
  await page.mouse.click(...setup.empty);
  const c0 = await cam();
  await page.mouse.move(px, py);
  await page.mouse.down({ button: 'middle' });
  for (let i = 1; i <= 6; i++) { await page.mouse.move(px + i * 10, py + i * 5); await page.waitForTimeout(20); }
  await page.mouse.up({ button: 'middle' });
  out.middlePans = (await cam()) !== c0;
  out.middleNoSelect = (await sel()) === '';
  // a middle click without moving selects nothing either
  await page.mouse.click(px, py, { button: 'middle' });
  out.middleClickNoSelect = (await sel()) === '';

  // 4. Shift+box, Esc mid-drag: no selection, no box left, orbit works again
  await page.keyboard.down('Shift');
  await page.mouse.move(setup.empty[0], setup.empty[1]);
  await page.mouse.down();
  await page.mouse.move(px + 80, py - 80, { steps: 5 });
  await page.keyboard.up('Shift');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  out.boxEscNoSelect = (await sel()) === '';
  out.boxHidden = await q(`[...document.querySelectorAll('.viewport div')].every((d) => !d.style.border || d.style.display === 'none')`);
  out.notStuckAfterBox = !(await stuck());

  setup = await measure(false);
  [px, py] = setup.part;
  out.partUnderPointer = await q(`window.__buildroom.interaction().pick(${px}, ${py}) === '${setup.id}'`);

  // 5. right-click menu, then a left click on empty space only closes it
  await page.mouse.click(px, py, { button: 'right' });
  await page.waitForTimeout(300);
  out.menuOpened = await q(`!!document.querySelector('[role=menu]')`);
  await page.mouse.click(...setup.empty);
  await page.waitForTimeout(300);
  out.menuClosed = await q(`!document.querySelector('[role=menu]')`);
  out.dismissKeepsSelection = (await sel()) === setup.id;

  // 6. gizmo drag, Esc before release: nothing moves, no history entry
  await page.keyboard.press('w');
  await page.waitForTimeout(200);
  const hist0 = await q<number>(`window.__buildroom.scene.getState().historyLabels.length`);
  const L = Math.hypot(...setup.axisDir);
  let grab: [number, number] | undefined;
  for (let s = 5; s < 220 && !grab; s += 3) {
    const p: [number, number] = [setup.origin[0] + setup.axisDir[0] / L * s, setup.origin[1] + setup.axisDir[1] / L * s];
    await page.mouse.move(...p);
    if (await q(`window.__buildroom.interaction().gizmo.axis`) === 'X') grab = p;
  }
  out.arrowFound = !!grab;
  if (grab) {
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) { await page.mouse.move(grab[0] + setup.axisDir[0] / L * 8 * i, grab[1] + setup.axisDir[1] / L * 8 * i); await page.waitForTimeout(20); }
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(400);
    out.gizmoEscPutBack = await q(`window.__buildroom.scene.getState().build.instances['${setup.id}'].transform[12]`) === setup.x0;
    out.gizmoEscNoHistory = await q<number>(`window.__buildroom.scene.getState().historyLabels.length`) === hist0;
    out.gizmoEscKeepsSelection = (await sel()) === setup.id;
    out.notStuckAfterGizmo = !(await stuck());
  }

  // 7. pane edge: drag, Esc puts the width back; drag and release keeps it; no text selected on the way
  const handle = page.locator('.pane-handle[data-edge=left]');
  const hb = await handle.boundingBox();
  if (hb) {
    const w0 = await q<number>(`document.querySelector('.pane-handle[data-edge=left]').getAttribute('aria-valuenow') * 1`);
    const hx = hb.x + hb.width / 2, hy = hb.y + 200;
    await page.mouse.move(hx, hy);
    await page.mouse.down();
    await page.mouse.move(hx - 60, hy, { steps: 4 });
    out.cursorWhileDragging = await q(`getComputedStyle(document.querySelector('.topbar')).cursor`);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    out.paneEscPutBack = await q<number>(`document.querySelector('.pane-handle[data-edge=left]').getAttribute('aria-valuenow') * 1`) === w0;
    await page.mouse.move(hx, hy);
    await page.mouse.down();
    await page.mouse.move(hx - 400, hy + 100, { steps: 8 }); // across the viewport and the parts list
    await page.mouse.up();
    out.paneResized = await q<number>(`document.querySelector('.pane-handle[data-edge=left]').getAttribute('aria-valuenow') * 1`) !== w0;
    out.noTextSelected = await q(`window.getSelection().toString() === ''`);
    out.notStuckAfterPane = !(await stuck());
  }

  // 8. Shift+click on two parts-list rows selects no text
  const rows = page.locator('.parts-col-list .name');
  if (await rows.count()) {
    await rows.first().click();
    await rows.first().click({ modifiers: ['Shift'] });
    await rows.first().dblclick();
    await page.keyboard.press('Escape');
    out.rowClicksNoText = await q(`window.getSelection().toString() === ''`);
  }
  return out;
}
