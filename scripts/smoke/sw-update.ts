/**
 * Updating an offline copy (src/app/sw.ts + src/app/updates.ts): a window that runs from the service worker
 * notices a new deploy, keeps running the old version until the user reloads from the notice, and that reload
 * lands on the new version (a plain reload would be served the old one from the cache), with the build kept.
 * Deploys a second build of the app into dist/ mid-test (GITHUB_SHA differs), and puts the first back after.
 */
import type { Page } from 'playwright-core';
import { execSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default async function (page: Page) {
  const r: Record<string, unknown> = {};
  const br = <T>(js: string) => page.evaluate(js) as Promise<T>;
  const appScript = () => br<string>(`document.querySelector('script[type=module][src*="index-"]')?.getAttribute('src') ?? ''`);
  const parts = () => br<number>(`Object.keys(window.__buildroom.scene.getState().build.instances).length`);
  await br(`navigator.serviceWorker.ready`);
  await page.waitForTimeout(1500);
  await page.reload();
  await page.waitForTimeout(2000);
  r.controlled = await br<boolean>(`!!navigator.serviceWorker.controller`);
  const oldScript = await appScript();
  const before = await parts();

  // deploy a different build into dist/
  const tmp = mkdtempSync(join(tmpdir(), 'br-sw-'));
  const saved = join(tmp, 'a'), next = join(tmp, 'b');
  cpSync('dist', saved, { recursive: true });
  execSync(`npx vite build --outDir ${next} --emptyOutDir`, { env: { ...process.env, GITHUB_SHA: 'feedfacecafe' }, stdio: 'ignore' });
  rmSync('dist', { recursive: true, force: true });
  cpSync(next, 'dist', { recursive: true });
  try {
    r.oldUntilAsked = (await page.reload(), await page.waitForTimeout(2000), await appScript()) === oldScript; // a plain reload stays on the cached version
    r.noticed = await br<boolean>(`window.__buildroom.checkUpdate()`);
    const mark = page.getByRole('button', { name: 'New version available' });
    await mark.waitFor({ timeout: 3000 });
    await mark.click();
    const nav = page.waitForEvent('load', { timeout: 60_000 });
    await page.getByRole('button', { name: 'Reload now' }).click();
    await nav;
    await page.waitForTimeout(2500);
    const newScript = await appScript();
    r.onNewVersion = !!newScript && newScript !== oldScript;
    r.buildKept = (await parts()) === before;
    r.noMarkAfter = (await mark.count()) === 0;
  } finally {
    rmSync('dist', { recursive: true, force: true });
    cpSync(saved, 'dist', { recursive: true });
    rmSync(tmp, { recursive: true, force: true });
  }
  return r;
}
