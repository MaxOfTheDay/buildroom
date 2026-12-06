/**
 * Offline (src/app/sw.ts, vite.config.ts `offline()`): after one visit the service worker keeps the app, so with
 * the network gone a reload still opens Buildroom with the build restored, the font is there and Cut (the
 * manifold WASM in a worker) still runs; `?nosw` removes the worker. Run with fixtures dropped (CI).
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const r: Record<string, unknown> = {};
  const br = <T>(js: string) => page.evaluate(js) as Promise<T>;
  r.workerActive = await br<boolean>(`navigator.serviceWorker.ready.then((reg) => !!reg.active)`);
  const parts = () => br<number>(`Object.keys(window.__buildroom.scene.getState().build.parts).length`);
  const before = await parts();
  r.hasParts = before > 0;
  await page.waitForTimeout(1500); // autosave (800 ms after the drop's last change)
  await page.reload();
  await page.waitForTimeout(2000);
  r.controlled = await br<boolean>(`!!navigator.serviceWorker.controller`);

  await page.context().setOffline(true);
  await page.reload();
  await page.waitForTimeout(3000);
  r.opensOffline = await br<boolean>(`!!window.__buildroom && !!document.querySelector('.viewport canvas')`);
  r.buildRestored = (await parts()) === before;
  r.fontOffline = await br<boolean>(`document.fonts.ready.then(() => document.fonts.check('13px "Inter Variable"'))`);
  r.cutOffline = await br<boolean>(`(async () => { const b = window.__buildroom; const s = b.scene.getState().build; const pid = Object.keys(s.parts)[0]; b.select(Object.values(s.instances).filter((i) => i.partId === pid).map((i) => i.id)); return b.run('parts.cut', { partId: pid, axis: 'z', offset: 2 }); })()`);
  r.cutMadePieces = (await parts()) === before + 1;
  r.noUpdateMarkOffline = (await page.getByRole('button', { name: 'New version available' }).count()) === 0;
  await page.context().setOffline(false);
  // escape hatch: ?nosw removes the worker and leaves the page on the network
  await page.goto(page.url().replace('?debug', '?debug&nosw'));
  await page.waitForTimeout(2000);
  r.noswRemoves = await br<number>(`navigator.serviceWorker.getRegistrations().then((rs) => rs.length)`) === 0;
  return r;
}
