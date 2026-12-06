/**
 * Viewport states (docs/design-system.md, "States on parts"): selected copies get an outline in every colour mode
 * (no box at rest), hovered copies a faint one,
 * hover is shared between the viewport and the parts list, and Colour by Issues puts a clickable mark on a part
 * with a problem (Grip's thin wall, in the clean fixture set). The plate never covers the outline: seen from low
 * down, the outline along the bottom edge of a part on the plate draws the same with and without the plate.
 * SMOKE_HASH='?debug&noautosave' SMOKE_STEPS=$PWD/scripts/smoke/viewport-states.ts npx tsx scripts/smoke.ts /tmp/s.png --drop <STLs>
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const out: Record<string, unknown> = {};
  const id = await q<string>(`(() => {
    const B = window.__buildroom, s = B.scene.getState();
    const id = Object.values(s.build.instances).find((i) => s.build.parts[i.partId].name.startsWith('Grip')).id;
    B.select([]);
    B.viewport().framePlate(B.interaction().allBox());
    return id;
  })()`);
  await page.waitForTimeout(800);
  const outlined = () => q<number>(`window.__buildroom.viewport().parts.outlinedCount()`);
  // the outline follows the selection, in data colour modes too; the box shows only while dragging
  out.noOutlineWithoutSelection = (await outlined()) === 0;
  await q(`(() => { const B = window.__buildroom; B.issues.setState({ colour: 'height' }); B.select(Object.keys(B.scene.getState().build.instances).slice(0, 2)); })()`);
  await page.waitForTimeout(1200); // normals arrive from the worker
  out.outlinesInHeightMode = (await outlined()) === 2;
  // the key sits under the Colour by menu (top right), with the scale's numbers
  const key = await q<{ text: string; top: number; right: number; vpTop: number; vpRight: number }>(`(() => {
    const l = document.querySelector('.vp-legend'), v = document.querySelector('.viewport'); const a = l.getBoundingClientRect(), b = v.getBoundingClientRect();
    return { text: l.textContent, top: a.top, right: a.right, vpTop: b.top, vpRight: b.right }; })()`);
  out.heightKeyHasNumbers = /^0.*\d+ mm$/.test(key.text.trim());
  out.keyDockedTopRight = key.top - key.vpTop < 120 && key.vpRight - key.right < 40;
  out.noBoxAtRest = await q(`!window.__buildroom.viewport().marks.root.visible`);
  await q(`window.__buildroom.issues.setState({ colour: 'thickness' })`);
  await page.waitForTimeout(1500);
  out.outlinesInWallThickness = (await outlined()) === 2;
  await q(`(() => { const B = window.__buildroom; B.issues.setState({ colour: 'plain' }); B.select([]); })()`);
  await page.waitForTimeout(300);
  // hovering a copy in the viewport lights its row
  const spot = await q<[number, number]>(`(() => {
    const B = window.__buildroom, vp = B.viewport(); B.select(['${id}']);
    const b = B.interaction().selectionBox(); B.select([]); const c = b.getCenter(b.min.clone()).project(vp.camera);
    const r = vp.renderer.domElement.getBoundingClientRect(); return [r.left + (c.x + 1) / 2 * r.width, r.top + (1 - c.y) / 2 * r.height];
  })()`);
  await page.mouse.move(...spot);
  await page.waitForTimeout(400);
  out.rowLitByViewportHover = (await page.locator('.parts-col-list li[data-hovered]').count()) === 1;
  out.hoverOutline = (await outlined()) === 1;
  await page.mouse.move(5, 5);
  // Colour by Issues: one mark for the copy outside, and clicking it selects it and shows the issue
  await q(`window.__buildroom.issues.setState({ colour: 'issues' })`);
  await page.waitForTimeout(1500);
  out.marks = await page.locator('.vp-issue-mark button').count();
  out.issuesKeyNoSelected = !/Selected/.test((await page.locator('.vp-legend').textContent()) ?? '');
  out.markNamesIssue = /wall/i.test((await page.locator('.vp-issue-mark button').first().getAttribute('aria-label')) ?? '');
  await page.locator('.vp-issue-mark button').first().click();
  await page.waitForTimeout(500);
  out.markClickSelects = await q(`window.__buildroom.scene.getState().selection.includes('${id}')`);
  out.markClickShowsIssue = await q(`!!window.__buildroom.issues.getState().focused`);
  await q(`window.__buildroom.issues.setState({ colour: 'plain' })`);
  await page.waitForTimeout(300);
  out.noMarksInPlain = (await page.locator('.vp-issue-mark').count()) === 0;
  out.outlineOverPlate = await outlineOverPlate(page);
  return out;
}

/** Outline pixels around each part seen from low down, with the plate (grid, outline, marker) drawn and hidden.
 * The hull dips below a part resting on the plate; plate lines that wrote depth cut its bottom edge into dashes. */
async function outlineOverPlate(page: Page): Promise<boolean> {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const names = await q<string[]>(`(() => { const s = window.__buildroom.scene.getState(); return Object.values(s.build.instances).map((i) => i.id); })()`);
  const counts: [number, number][] = [];
  for (const id of names.slice(0, 4)) {
    const rect = await q<{ x: number; y: number; width: number; height: number }>(`(() => {
      const B = window.__buildroom, vp = B.viewport(); B.select(['${id}']);
      const b = B.interaction().selectionBox(), c = b.getCenter(b.min.clone()), d = b.getSize(b.max.clone()).length() * 2.2;
      const e = 14 * Math.PI / 180, az = -55 * Math.PI / 180;
      vp.controls.target.copy(c); vp.camera.position.set(c.x + d * Math.cos(e) * Math.sin(az), c.y - d * Math.cos(e) * Math.cos(az), c.z + d * Math.sin(e));
      vp.controls.update(); vp.invalidate();
      const r = vp.renderer.domElement.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height };
    })()`);
    const blue = async (plate: boolean) => {
      await q(`(() => { const vp = window.__buildroom.viewport(); vp.volumeGroup.visible = ${plate}; vp.invalidate(); })()`);
      await page.waitForTimeout(700);
      const png = (await page.screenshot({ clip: rect })).toString('base64');
      return q<number>(`new Promise((ok) => { const im = new Image(); im.onload = () => {
        const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i + 2] > d[i] + 50 && d[i + 2] > d[i + 1] + 25) n++;
        ok(n); }; im.src = 'data:image/png;base64,${png}'; })`);
    };
    counts.push([await blue(true), await blue(false)]);
  }
  await q(`(() => { const B = window.__buildroom; B.viewport().volumeGroup.visible = true; B.select([]); B.viewport().invalidate(); })()`);
  console.log('[smoke-info] outline px with/without plate', JSON.stringify(counts));
  return counts.every(([withPlate, without]) => without > 0 && withPlate >= without * 0.97);
}
