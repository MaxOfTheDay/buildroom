/** Wall-thickness heatmap (vertex pulling): draws after measuring, follows the minimum wall, and a click still picks a copy. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const br = <T>(f: string) => page.evaluate(f) as Promise<T>;
  await page.waitForFunction(() => { const s = (window as any).__buildroom.issues.getState(); return s.pending === 0 && s.measuring === 0; }, null, { timeout: 60000 });
  await br(`(() => { const b = window.__buildroom; b.select([]); b.issues.setState({ colour: 'thickness' }); })()`);
  await page.waitForTimeout(1500);
  const stats = () => br<{ backend: string; triangles: number }>(`(() => { const s = window.__buildroom.viewport().stats; return { backend: s.backend, triangles: s.triangles }; })()`);
  const drawn = await stats();
  await page.screenshot({ path: process.env.SMOKE_SHOT_HEAT ?? '/tmp/heat.png' });
  await br(`window.__buildroom.run('build.setSettings', { minWall: 3 })`);
  await page.waitForTimeout(800);
  await page.screenshot({ path: (process.env.SMOKE_SHOT_HEAT ?? '/tmp/heat.png').replace('.png', '-3mm.png') });
  const canvas = page.locator('canvas').first();
  const box = (await canvas.boundingBox())!;
  // click the first copy where it is drawn: project its centre through the viewport camera
  const at = await br<[number, number] | null>(`(() => { const b = window.__buildroom, vp = b.viewport(); const inst = Object.values(b.scene.getState().build.instances)[0]; if (!inst) return null;
    const m = inst.transform; const p = vp.camera.position.clone().set(m[12], m[13], m[14] + 2).project(vp.camera); return [(p.x + 1) / 2, (1 - p.y) / 2]; })()`);
  if (at) await page.mouse.click(box.x + at[0] * box.width, box.y + at[1] * box.height);
  await page.waitForTimeout(400);
  const picked = await br<number>(`window.__buildroom.scene.getState().selection.length`);
  return { drawn, picked, minWall: await br(`window.__buildroom.issues.getState().minWall`) };
}
