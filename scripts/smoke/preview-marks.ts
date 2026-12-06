/**
 * Previews mark what they change, and say green only when green is on screen. On the sample build:
 * - Repair on Cracked bauble (part card): the bar names the hole and the fill is drawn green over the part
 *   (pixels counted in Plain and in Issues colouring, against the same view without the preview).
 * - Repair from the palette with a clean part selected previews the part that needs it, not the clean one.
 * - The green shows in every Colour by mode, Wall thickness included (its heatmap path used to hide the marks).
 * - Ctrl+Z with the preview open cancels it and leaves the history alone; the bar never covers the camera buttons.
 * - Inside-out star (dropped): the turned triangles are marked and the bar says so.
 * - Cut (live preview in the tool) marks a piece of the tree green too.
 * Run without --drop (it adds the sample build). SMOKE_SHOT_DIR saves screenshots.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const dir = process.env.SMOKE_SHOT_DIR;
  const out: Record<string, unknown> = {};
  await page.getByRole('button', { name: /sample build/i }).first().click();
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 30000 });
  await page.waitForFunction(() => (window as any).__buildroom.issues.getState().issues.some((i: any) => i.fixCommandId === 'parts.repair'), null, { timeout: 30000 });
  await page.waitForTimeout(1500);

  const row = (name: string) => page.locator('.parts-col-list li').filter({ hasText: name }).locator('button.name').first();
  const bar = () => q<string>(`document.querySelector('.preview-bar span')?.textContent ?? ''`);
  const waitBar = () => page.waitForFunction(() => { const t = document.querySelector('.preview-bar span')?.textContent ?? ''; return !!t && !/Preparing/.test(t); }, null, { timeout: 20000 });
  const cancel = async () => { await page.locator('.preview-bar').getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(400); };
  /** Green pixels (the preview's "added" colour) in the viewport canvas. */
  const green = async (name: string) => {
    await q(`window.__buildroom.viewport().invalidate()`);
    await page.waitForTimeout(700);
    const rect = await q<{ x: number; y: number; width: number; height: number }>(`(() => { const r = window.__buildroom.viewport().renderer.domElement.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })()`);
    const shot = await page.screenshot({ clip: rect });
    if (dir) await page.screenshot({ path: `${dir}/${name}.png`, clip: rect });
    return q<number>(`new Promise((ok) => { const im = new Image(); im.onload = () => {
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 1] > d[i] + 60 && d[i + 1] > d[i + 2] + 25) n++;
      ok(n); }; im.src = 'data:image/png;base64,${shot.toString('base64')}'; })`);
  };
  // the hole of the sample bauble faces +X: look from the front-right, framed on the part
  const frame = async () => {
    await q(`(() => { const B = window.__buildroom, vp = B.viewport();
      const b = B.interaction().selectionBox(), c = b.getCenter(b.min.clone()), d = b.getSize(b.max.clone()).length() * 1.6;
      const e = 20 * Math.PI / 180, az = 50 * Math.PI / 180;
      vp.controls.target.copy(c); vp.camera.position.set(c.x + d * Math.cos(e) * Math.sin(az), c.y - d * Math.cos(e) * Math.cos(az), c.z + d * Math.sin(e));
      vp.controls.update(); vp.invalidate(); })()`);
    await page.waitForTimeout(500);
  };

  // 1. Repair from the part card, Plain colouring (the default) and Issues
  await row('Cracked bauble').click();
  await page.waitForTimeout(400);
  await frame();
  const before = await green('repair-before');
  await page.locator('.part-card, .part-inspector').getByRole('button', { name: /^Repair/ }).first().click();
  await waitBar();
  out.repairBar = await bar();
  out.repairBarNamesHole = /closes 1 hole/.test(out.repairBar as string) && /Green/.test(out.repairBar as string);
  const plain = await green('repair-plain');
  await q(`window.__buildroom.issues.setState({ colour: 'issues' })`);
  const issues = await green('repair-issues');
  await q(`window.__buildroom.issues.setState({ colour: 'thickness' })`);
  const thickness = await green('repair-thickness');
  await q(`window.__buildroom.issues.setState({ colour: 'plain', draw: 'xray' })`);
  const xray = await green('repair-xray');
  await q(`window.__buildroom.issues.setState({ draw: 'solid' })`);
  out.greenPx = { before, plain, issues, thickness, xray };
  out.repairGreenPlain = plain > before + 30;
  out.repairGreenIssues = issues > before + 30;
  out.repairGreenThickness = thickness > before + 30;
  out.repairGreenXray = xray > before + 30;
  out.barClearOfCamera = await q<boolean>(`(() => { const a = document.querySelector('.preview-bar').getBoundingClientRect(), b = document.querySelector('.vp-camera').getBoundingClientRect();
    return a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom; })()`);
  // Ctrl+Z in a preview steps out of it: the history stays as it was
  const history = () => q<string>(`JSON.stringify(window.__buildroom.scene.getState().historyLabels)`);
  const h0 = await history();
  await page.locator('canvas').first().focus();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(800);
  out.undoClosesPreview = (await q<number>(`document.querySelectorAll('.preview-bar').length`)) === 0;
  out.undoKeepsHistory = (await history()) === h0;
  out.greenGoneAfterCancel = (await green('repair-cancelled')) <= before + 5;

  // an inside-out part: the turned triangles are marked
  const star = [...(await import('node:fs')).readFileSync('public/samples/Inside-out star.stl')];
  await page.evaluate((data) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(data)], 'Inside-out star.stl'));
    const el = document.querySelector('.viewport')!;
    el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true }));
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
  }, star);
  await page.waitForFunction(() => (window as any).__buildroom.issues.getState().issues.some((i: any) => i.kind === 'flipped-normals'), null, { timeout: 30000 });
  await row('Inside-out star').click();
  await page.waitForTimeout(400);
  await frame();
  const starBefore = await green('star-before');
  await page.locator('.part-card, .part-inspector').getByRole('button', { name: /^Repair/ }).first().click();
  await waitBar();
  out.starBar = await bar();
  out.starBarNamesTurned = /turns 20 inside-out triangles outward\. Green shows the turned triangles\./.test(out.starBar as string);
  out.starGreen = (await green('star-preview')) > starBefore + 30;
  await cancel();

  // 2. Palette Repair with a clean part selected: previews the part that needs it
  await row('Star topper').click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Repair');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await waitBar();
  out.paletteBar = await bar();
  out.paletteTargetsRepairable = /^Repair (Cracked bauble|2 parts): closes 1 hole/.test(out.paletteBar as string); // the parts that need it, not the clean Star topper
  await cancel();

  // 3. Cut's live preview marks a piece green (a closed part: the bauble needs its repair first)
  await row('Christmas tree').click();
  await page.waitForTimeout(300);
  await frame();
  const cutBefore = await green('cut-before');
  await page.locator('.vp-tools').getByRole('radio', { name: 'Cut', exact: true }).click();

  await page.waitForFunction(() => /Cutting/.test(document.querySelector('.tool-panel-status')?.textContent ?? ''), null, { timeout: 30000 });
  const cut = await green('cut-preview');
  out.cutPx = { cutBefore, cut };
  out.cutGreen = cut > cutBefore + 30;
  await page.locator('.tool-panel').getByRole('button', { name: 'Cancel' }).click();
  return out;
}
