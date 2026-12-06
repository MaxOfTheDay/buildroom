/**
 * Section view look on the sample build (review https://claude.ai/artifact/2Sf1Z5EuXi4Hyb2oQ35gAd):
 * - a Z cut through the tree is filled in Wall thickness too (the middle of the cut is the grey cap, not the hollow
 *   inside), and in Plain;
 * - cut-line twins are drawn while the section is on, in Plain and in Wall thickness, and gone once it is off;
 * - the Z tag says what the cut crosses ("6.9 % of plate · 3 parts") and names them in its tooltip;
 * - seen from the top, the Z handle and its tag stay clear of the view cube and the camera buttons.
 * Run without --drop (it adds the sample build). SMOKE_SHOT_DIR saves screenshots.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const dir = process.env.SMOKE_SHOT_DIR;
  const out: Record<string, unknown> = {};
  const q = <T>(js: string) => page.evaluate(js) as Promise<T>;
  await q(`window.__buildroom.run('machine.select', { machineId: 'eos-p396' })`);
  await page.getByRole('button', { name: /sample build/i }).first().click();
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 30000 });
  await page.keyboard.press('Alt+2');
  await page.waitForSelector('.xsection svg', { timeout: 30000 });
  await page.waitForTimeout(1500);
  const colour = async (c: string) => { await q(`window.__buildroom.issues.setState({ colour: '${c}' })`); await page.waitForTimeout(c === 'thickness' ? 4000 : 600); };
  // look down at the tree from the front-right, close enough that its cut fills a patch
  const tree = await q<[number, number]>(`(() => { const s = window.__buildroom.scene.getState().build; const p = Object.values(s.parts).find((p) => p.name === 'Christmas tree'); const i = Object.values(s.instances).find((i) => i.partId === p.id); return [i.transform[12], i.transform[13]]; })()`);
  await q(`(() => { const vp = window.__buildroom.viewport(); vp.cameraState = { position: [${tree[0]} + 60, ${tree[1]} - 110, 150], target: [${tree[0]}, ${tree[1]}, 20] }; vp.invalidate(); })()`);
  await page.waitForTimeout(500);
  await page.evaluate(() => (document.querySelector('canvas') as HTMLElement).focus());
  await page.keyboard.press('s');
  await page.waitForTimeout(400);
  await page.locator('button.tag').filter({ hasText: /^Z/ }).first().click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('20');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1200);
  /** Mean brightness (0–255) of a 21 px patch at the cut's middle (the tree's axis at z = 20). */
  const middle = async (name: string) => {
    await q(`window.__buildroom.viewport().invalidate()`);
    await page.waitForTimeout(700);
    const at = await q<{ x: number; y: number }>(`(() => { const vp = window.__buildroom.viewport(); const r = vp.renderer.domElement.getBoundingClientRect();
      const p = vp.camera.position.clone().set(${tree[0]}, ${tree[1]}, 20).project(vp.camera); return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height }; })()`);
    if (dir) await page.screenshot({ path: `${dir}/section-${name}.png` });
    const shot = await page.screenshot({ clip: { x: at.x - 10, y: at.y - 10, width: 21, height: 21 } });
    return q<number>(`new Promise((ok) => { const im = new Image(); im.onload = () => {
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; let t = 0;
      for (let i = 0; i < d.length; i += 4) t += (d[i] + d[i + 1] + d[i + 2]) / 3;
      ok(Math.round(t / (d.length / 4))); }; im.src = 'data:image/png;base64,${shot.toString('base64')}'; })`);
  };
  const lines = () => q<number>(`(() => { let n = 0; window.__buildroom.viewport().parts.root.traverse((o) => { if (o.isInstancedMesh && o.visible && o.count > 0 && o.material.opacityNode) n++; }); return n; })()`);
  await colour('plain');
  out.plainMiddle = await middle('plain');
  out.plainLines = await lines();
  await colour('thickness');
  out.thicknessMiddle = await middle('thickness');
  out.thicknessLines = await lines();
  out.capPlain = (out.plainMiddle as number) > 60;
  out.capThickness = (out.thicknessMiddle as number) > 60; // the hollow inside reads ~25–40 (plate and trunk in shadow)
  out.linesDrawn = (out.plainLines as number) > 0 && (out.thicknessLines as number) > 0;
  // the tag's readout and tooltip
  const tag = () => q<string>(`[...document.querySelectorAll('button.tag')].map((t) => t.textContent).find((t) => t?.startsWith('Z')) ?? ''`);
  out.tag = await tag();
  out.tagReadout = /Z\s*20\.0 · \d+\.\d % of plate · 3 parts/.test(out.tag as string);
  await page.locator('button.tag').filter({ hasText: /^Z/ }).first().hover();
  await page.waitForTimeout(900);
  out.tip = await q<string>(`document.querySelector('[role="tooltip"]')?.textContent ?? ''`);
  out.tipNames = /Cuts .*Christmas tree/.test(out.tip as string);
  // top view: the handle avoids the cube and the camera buttons
  await page.mouse.move(5, 5);
  await colour('plain');
  await q(`(() => { const vp = window.__buildroom.viewport(); vp.view('top'); vp.invalidate(); })()`);
  await page.waitForTimeout(800);
  if (dir) await page.screenshot({ path: `${dir}/section-top.png` });
  out.tagClear = await q<boolean>(`(() => { const h = [...document.querySelectorAll('.vp-plane-handle')].map((e) => e.getBoundingClientRect());
    const c = [...document.querySelectorAll('.vp-cube, .vp-camera')].map((e) => e.getBoundingClientRect());
    return h.length > 0 && h.every((a) => c.every((b) => a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom)); })()`);
  // off: no line twins left
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.querySelector('canvas') as HTMLElement).focus());
  await page.keyboard.press('s');
  await page.waitForTimeout(600);
  out.offNoLines = (await lines()) === 0;
  return out;
}
