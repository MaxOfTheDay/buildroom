/**
 * Save and reopen: samples → rename → Ctrl+S (download, no File System Access in headless) → reload restores the
 * build from autosave → Start new → drop the saved file → the build is back, with Undo; build menu shows where it is kept.
 * Run with SMOKE_HASH='?debug'.
 */
import type { Page } from 'playwright-core';
import { readFile } from 'node:fs/promises';
const B = 'window.__buildroom.scene.getState()';
export default async function (page: Page) {
  const st = () => page.evaluate(`(() => { const s = ${B}; return { name: s.build.name, parts: Object.keys(s.build.parts).length, copies: Object.keys(s.build.instances).length, canUndo: s.canUndo, toast: s.result?.text, action: s.result?.action?.label }; })()`) as Promise<Record<string, unknown>>;
  const out: Record<string, unknown> = {};
  await page.evaluate(() => { delete (window as any).showSaveFilePicker; delete (window as any).showOpenFilePicker; }); // headless: downloads
  await page.getByRole('button', { name: 'Load sample build', exact: true }).click();
  await page.waitForFunction(`Object.keys(${B}.build.instances).length > 0`, null, { timeout: 20000 });
  await page.evaluate(`window.__buildroom.run('build.rename', { name: 'Smoke tray' })`);
  await page.waitForTimeout(2500); // autosave
  out.before = await st();

  const dl = page.waitForEvent('download');
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press('Control+s');
  const d = await dl;
  const path = `/tmp/${d.suggestedFilename()}`;
  await d.saveAs(path);
  const bytes = await readFile(path);
  out.saved = { file: d.suggestedFilename(), kb: Math.round(bytes.length / 1024) };

  await page.reload();
  await page.waitForFunction(`Object.keys(${B}.build.instances).length > 0`, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  out.afterReload = await st();
  await page.screenshot({ path: '/tmp/smoke-restore.png' });

  await page.getByRole('button', { name: 'Start new' }).click();
  await page.waitForTimeout(800);
  out.afterStartNew = await st();

  await page.evaluate(async (data) => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(data)], 'Smoke_tray.buildroom.3mf'));
    const el = document.querySelector('.viewport')!;
    el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true }));
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
  }, [...bytes]);
  await page.waitForFunction(`Object.keys(${B}.build.instances).length > 0`, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  out.afterOpen = await st();

  await page.getByRole('button', { name: /^Build file menu/ }).click();
  await page.waitForTimeout(300);
  out.menu = await page.evaluate(() => document.querySelector('.save-state')?.textContent);
  await page.screenshot({ path: '/tmp/smoke-menu.png' });
  return out;
}
