/**
 * When the viewport can't draw (src/viewport/support.ts, src/app/ViewportHost.tsx): a lost GPU device or WebGL
 * context stops drawing and offers Restart view, which brings back a new view with the same camera and parts;
 * a browser without WebGPU and WebGL 2 says what to do instead of failing. Run with fixtures dropped (CI).
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const r: Record<string, unknown> = {};
  const br = <T>(js: string) => page.evaluate(js) as Promise<T>;
  r.hasParts = await br<number>(`Object.keys(window.__buildroom.scene.getState().build.instances).length`) > 0;
  await page.keyboard.press('7'); // top view: a camera the restart must keep
  await page.waitForTimeout(300);
  const before = await br<{ position: number[] }>(`window.__buildroom.viewport().cameraState`);

  // lose the context the way a driver reset does (WebGL), or the device (WebGPU)
  r.backend = await br<string>(`(() => {
    const vp = window.__buildroom.viewport();
    const b = vp.renderer.backend;
    if (!b.isWebGPUBackend) { b.gl.getExtension('WEBGL_lose_context').loseContext(); return 'WebGL 2'; }
    vp.renderer.onDeviceLost({ api: 'WebGPU', message: 'smoke' }); return 'WebGPU';
  })()`);
  const stopped = page.getByText('The 3D view stopped');
  await stopped.waitFor({ timeout: 3000 });
  r.saysStopped = true;
  r.stoppedDrawing = await br<boolean>(`window.__buildroom.viewport().lost === true`);
  await page.getByRole('button', { name: 'Restart view' }).click();
  await page.waitForTimeout(2500);
  r.messageGone = (await stopped.count()) === 0;
  r.newViewDraws = await br<boolean>(`(() => { const vp = window.__buildroom.viewport(); return !!vp && !vp.lost && vp.stats.framesDrawn > 0; })()`);
  r.oneCanvas = await br<number>(`document.querySelectorAll('.viewport canvas').length`) === 1;
  const after = await br<{ position: number[] }>(`window.__buildroom.viewport().cameraState`);
  r.cameraKept = after.position.every((v, i) => Math.abs(v - before.position[i]) < 1e-3);

  // a browser with neither WebGPU nor WebGL 2
  const ctx = await page.context().browser()!.newContext({ viewport: { width: 1440, height: 900 } });
  const p2 = await ctx.newPage();
  const errors: string[] = [];
  p2.on('pageerror', (e) => errors.push(e.message));
  await p2.addInitScript(`(() => {
    Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true });
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...a) { return /webgl/.test(type) ? null : get.call(this, type, ...a); };
  })()`);
  await p2.goto(page.url());
  await p2.waitForTimeout(2500);
  r.noGpuSays = await p2.getByText("This browser can't draw the 3D view").isVisible();
  r.noGpuAdvice = await p2.getByText(/Turn on hardware acceleration/).isVisible();
  r.noGpuAppRuns = await p2.getByRole('button', { name: 'Settings' }).isVisible();
  r.noGpuNoErrors = errors.length === 0;
  r.noGpuErrors = errors;
  await ctx.close();
  return r;
}
