/**
 * The service worker's kill switch (vite.config.ts `offline()`, PWA_SELF_DESTROY=1): deploying a build made with
 * it removes the worker and its caches from every installed copy on its next visit, and the app keeps working
 * from the network with the build restored. The emergency path for a broken offline copy, so it is tested.
 * Deploys the kill-switch build into dist/ mid-test and puts the normal one back after. Run with fixtures dropped.
 */
import type { Page } from 'playwright-core';
import { execSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default async function (page: Page) {
  const r: Record<string, unknown> = {};
  const br = <T>(js: string) => page.evaluate(js) as Promise<T>;
  const parts = () => br<number>(`Object.keys(window.__buildroom.scene.getState().build.instances).length`);
  await br(`navigator.serviceWorker.ready`);
  await page.waitForTimeout(1500); // autosave has the dropped build
  await page.reload();
  await page.waitForTimeout(2000);
  r.controlledBefore = await br<boolean>(`!!navigator.serviceWorker.controller`);
  r.cachedBefore = await br<number>(`caches.keys().then((k) => k.length)`) > 0;
  const before = await parts();

  const tmp = mkdtempSync(join(tmpdir(), 'br-kill-'));
  const saved = join(tmp, 'a'), kill = join(tmp, 'b');
  cpSync('dist', saved, { recursive: true });
  execSync(`npx vite build --outDir ${kill} --emptyOutDir`, { env: { ...process.env, PWA_SELF_DESTROY: '1', GITHUB_SHA: 'deadbeef00' }, stdio: 'ignore' });
  rmSync('dist', { recursive: true, force: true });
  cpSync(kill, 'dist', { recursive: true });
  try {
    // an open window notices the deploy (updates.ts asks the worker to update); the self-destroying worker
    // installs, clears the caches, unregisters and reloads its pages once, onto the network copy
    const nav = page.waitForEvent('load', { timeout: 60_000 });
    await br(`window.__buildroom.checkUpdate()`);
    await nav;
    r.reloadedOnce = true;
    await page.waitForTimeout(2000);
    await page.reload();
    await page.waitForTimeout(2500);
    r.workerGone = await br<number>(`navigator.serviceWorker.getRegistrations().then((rs) => rs.length)`) === 0;
    r.cachesGone = await br<number>(`caches.keys().then((k) => k.filter((n) => /workbox|cad-reader|samples|fonts/.test(n)).length)`) === 0;
    r.appRuns = await br<boolean>(`!!window.__buildroom && !!document.querySelector('.viewport canvas')`);
    r.buildKept = (await parts()) === before;
  } finally {
    rmSync('dist', { recursive: true, force: true });
    cpSync(saved, 'dist', { recursive: true });
    rmSync(tmp, { recursive: true, force: true });
  }
  return r;
}
