/**
 * Panes crop, they never move the scene: open, close and drag the issues tray, the panel and the parts column, and
 * check that two world points keep their window pixel; a view button re-frames. Needs a build with issues:
 * SMOKE_HASH='?debug' SMOKE_STEPS=$PWD/scripts/smoke/panes.ts npx tsx scripts/smoke.ts /tmp/p.png --drop <a broken fixture>
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const where = () => page.evaluate(() => {
    const vp = (window as unknown as { __buildroom: { viewport(): { camera: { position: { constructor: new (x: number, y: number, z: number) => { project(c: unknown): { x: number; y: number } } } }; container: HTMLElement } } }).__buildroom.viewport();
    const V = vp.camera.position.constructor, r = vp.container.getBoundingClientRect();
    return [[0, 0, 0], [100, -100, 50]].map(([x, y, z]) => { const v = new V(x, y, z).project(vp.camera); return `${Math.round(r.left + (v.x + 1) / 2 * r.width)},${Math.round(r.top + (1 - v.y) / 2 * r.height)}`; }).join(' ');
  });
  const drag = async (sel: string, dx: number, dy: number) => {
    const b = await page.locator(sel).boundingBox();
    if (!b) return false;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, { steps: 6 }); await page.mouse.up();
    await page.waitForTimeout(250);
    return true;
  };
  const start = await where();
  const out: Record<string, unknown> = { start };
  const toggle = page.locator('section.tray button').first();
  // the issues list is closed until asked for: open it, drag its handle, close it again
  if (await toggle.count()) {
    await toggle.click(); await page.waitForTimeout(250); out.trayToggleKeeps = await where() === start;
    if (await drag('.tray .pane-handle', 0, -100)) out.trayDragKeeps = await where() === start;
    await toggle.click(); await page.waitForTimeout(250);
  }
  await drag('.panel .pane-handle', -120, 0);
  out.panelDragKeeps = await where() === start;
  await drag('.parts-col > .pane-handle', 80, 0);
  out.partsDragKeeps = await where() === start;
  await page.evaluate(() => (window as unknown as { __buildroom: { viewport(): { view(n: string): void } } }).__buildroom.viewport().view('iso'));
  await page.waitForTimeout(250);
  out.viewReframes = await where() !== start;
  return out;
}
