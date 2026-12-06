/**
 * Updating from a window the service worker does not control yet (src/app/sw.ts): the first visit, a private
 * window, or a hard reload (Shift+F5) leave the page uncontrolled while the worker installs underneath. Reload now
 * must still land on the new version, and quickly. Two deploys go out while the window is open (the second after
 * the first has been noticed and its worker is waiting), so the reload must land on the newest, not hang on the
 * one that was waiting. Deploys builds into dist/ mid-test and puts the first back after.
 */
import type { Page } from 'playwright-core';
import { execSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const RELOAD_BUDGET_MS = 15_000;

export default async function (page: Page) {
  const r: Record<string, unknown> = {};
  const br = <T>(js: string) => page.evaluate(js) as Promise<T>;
  const commit = () => br<string>(`window.__buildroom.buildInfo?.commit ?? ''`);
  const parts = () => br<number>(`Object.keys(window.__buildroom.scene.getState().build.instances).length`);
  await br(`navigator.serviceWorker.ready`);
  await page.waitForTimeout(1500); // let autosave keep the dropped parts
  r.uncontrolled = await br<boolean>(`!navigator.serviceWorker.controller`);
  const before = await parts();

  const tmp = mkdtempSync(join(tmpdir(), 'br-sw1-'));
  const saved = join(tmp, 'a');
  cpSync('dist', saved, { recursive: true });
  const deploy = (sha: string) => {
    const out = join(tmp, sha);
    execSync(`npx vite build --outDir ${out} --emptyOutDir`, { env: { ...process.env, GITHUB_SHA: sha }, stdio: 'ignore' });
    rmSync('dist', { recursive: true, force: true });
    cpSync(out, 'dist', { recursive: true });
  };
  try {
    deploy('b0b0b0b0b0b0');
    r.noticed = await br<boolean>(`window.__buildroom.checkUpdate()`);
    await page.waitForTimeout(4000); // the worker for the first deploy installs and waits
    deploy('c0c0c0c0c0c0'); // a second deploy while the first one waits
    const mark = page.getByRole('button', { name: 'New version available' });
    await mark.waitFor({ timeout: 3000 });
    await mark.click();
    const t0 = Date.now();
    const nav = page.waitForEvent('load', { timeout: RELOAD_BUDGET_MS }).then(() => true, () => false);
    await page.getByRole('button', { name: 'Reload now' }).click();
    r.reloaded = await nav;
    r.reloadMs = Date.now() - t0;
    await page.waitForTimeout(2500);
    r.onNewest = (await commit()).startsWith('c0c0c0');
    r.buildKept = (await parts()) === before;
  } finally {
    rmSync('dist', { recursive: true, force: true });
    cpSync(saved, 'dist', { recursive: true });
    rmSync(tmp, { recursive: true, force: true });
  }
  return r;
}
