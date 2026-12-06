/**
 * The canvas follows a pixel-ratio change (window moved to another screen, page zoom): health review S8.
 * Emulates a 1× → 2× screen through CDP (with a small width change, since headless Chrome fires no resolution
 * media-query change) and checks the renderer's ratio and canvas size. SMOKE_HASH='?debug'.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const ratio = () => page.evaluate(() => { const vp = (window as any).__buildroom.viewport(); return { r: vp.renderer.getPixelRatio(), w: vp.renderer.domElement.width, css: vp.renderer.domElement.clientWidth }; });
  await page.waitForFunction(() => !!(window as any).__buildroom.viewport(), null, { timeout: 20000 });
  const size = page.viewportSize()!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: false });
  await page.waitForTimeout(500);
  const before = await ratio();
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: size.width - 20, height: size.height, deviceScaleFactor: 2, mobile: false });
  await page.waitForTimeout(800);
  const after = await ratio();
  if (!(after.r > before.r)) throw new Error(`pixel ratio stayed ${after.r} after the screen went 1× → 2×`);
  if (!(after.w > before.w)) throw new Error(`canvas stayed ${after.w} px wide`);
  return { before, after };
}
