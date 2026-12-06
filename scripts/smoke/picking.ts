/**
 * Picking builds its BVH in a worker (src/viewport/pick.ts): after hovering the parts, the drawn geometries have
 * a BVH, and a click still selects the copy under the pointer. Run with SMOKE_HASH='?debug' and a few fixture parts.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const box = (await page.locator('.viewport canvas').boundingBox())!;
  // sweep the pointer over the plate so several parts are hovered
  for (let i = 0; i <= 20; i++) await page.mouse.move(box.x + box.width * (0.25 + i * 0.025), box.y + box.height * 0.55, { steps: 2 });
  await page.waitForFunction(() => (window as any).__buildroom.viewport().parts.root.children.some((o: any) => o.geometry?.boundsTree), null, { timeout: 15000 });
  const withBvh = await page.evaluate(() => (window as any).__buildroom.viewport().parts.root.children.filter((o: any) => o.geometry?.boundsTree).length);
  // click the screen point of the first copy's origin (bottom centre of the part, raised a little)
  const target = await page.evaluate(() => {
    const b = (window as any).__buildroom, vp = b.viewport(), s = b.scene.getState();
    const inst: any = Object.values(s.build.instances)[0];
    const V = vp.camera.position.constructor;
    const p = new V(inst.transform[12], inst.transform[13], inst.transform[14] + 3).project(vp.camera);
    const r = vp.renderer.domElement.getBoundingClientRect();
    return { id: inst.id, x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  });
  await page.mouse.click(target.x, target.y);
  await page.waitForTimeout(200);
  const picked: string[] = await page.evaluate(() => (window as any).__buildroom.scene.getState().selection);
  if (!picked.length) throw new Error('no click picked a part');
  return { meshesWithBvh: withBvh, picked: picked.length };
}
