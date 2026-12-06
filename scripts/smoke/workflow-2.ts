/**
 * Journey review workflow fixes W8, W11, W13: a smaller machine says how many copies no longer fit (toast with
 * Auto-nest and Undo) and the next step fixes placement first; undo of a remove puts the part back in its list
 * place, and a build opened from a file says its history starts there; "?" lists every keyboard shortcut, and the
 * palette reads as actions ("…" for those that open something), not "Preview" / "Open panel".
 * Runs on the sample build (no --drop).
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  const r: Record<string, unknown> = {};
  const B = 'window.__buildroom';
  const settle = () => page.waitForFunction(`(() => { const s = ${B}.issues.getState(); return s.pending === 0 && s.measuring === 0 && !s.checkingPlacement; })()`, null, { timeout: 120000 }).then(() => page.waitForTimeout(400));
  await page.getByRole('button', { name: /^Try the sample build/ }).click();
  await page.waitForFunction(`Object.keys(${B}.scene.getState().build.instances).length > 0`, null, { timeout: 30000 });
  await settle();

  // W13: ? opens the keyboard shortcuts; the palette has no "Preview" / "Open panel" column
  await page.locator('canvas').first().focus(); await page.keyboard.press('Shift+Slash');
  await page.waitForTimeout(400);
  r.shortcutsTitle = await q<string>(`document.querySelector('[role=dialog] h2')?.textContent ?? ''`);
  r.shortcutRows = await page.locator('[role=dialog] [cmdk-item]').count();
  r.shortcutsOpen = /Keyboard shortcuts/.test(r.shortcutsTitle as string) && (r.shortcutRows as number) > 15;
  r.listsDuplicate = (await page.locator('[role=dialog] [cmdk-item]', { hasText: 'Duplicate' }).count()) > 0;
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  await page.keyboard.press('Control+k'); await page.waitForTimeout(400);
  const shortcuts = await page.locator('[role=dialog] [cmdk-item] [data-slot=command-shortcut]').allTextContents();
  r.noModeHints = !shortcuts.some((t) => /^(Preview|Open panel)$/.test(t.trim()));
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);

  // W11: undo of a remove puts the part back in its place in the list
  const names = () => page.locator('.parts-col-list li.part [data-row-main]').allTextContents();
  const before = await names();
  await q(`(() => { const b = ${B}.scene.getState().build; ${B}.select(Object.values(b.instances).filter((i) => b.parts[i.partId].name === 'Ornament hook').map((i) => i.id)); })()`);
  await q(`${B}.run('instances.delete')`); await page.waitForTimeout(300);
  await q(`${B}.undo()`); await page.waitForTimeout(400);
  r.undoKeepsOrder = JSON.stringify(await names()) === JSON.stringify(before);
  // a build opened (here: loaded as from a file) starts its history there, and says so
  await q(`${B}.loadBuild(${B}.scene.getState().build)`); await page.waitForTimeout(300);
  r.openedSaysSo = await q<boolean>(`!!${B}.scene.getState().opened && !${B}.scene.getState().canUndo`);
  await settle();

  // W8: a smaller machine: the view frames the plate, a toast counts the copies outside with Auto-nest and Undo
  await page.getByRole('button', { name: /^Machine:/ }).click(); await page.waitForTimeout(300);
  await page.keyboard.type('Fuse 1'); await page.waitForTimeout(300);
  await page.locator('[data-slot=command-item]', { hasText: /^Fuse 1/ }).first().click();
  await page.waitForTimeout(800);
  r.toast = await q<string>(`document.querySelector('.vp-toast-region [role=status]')?.textContent ?? ''`);
  r.toastCounts = /\d+ cop(y|ies) outside .*Fuse 1/.test(r.toast as string) && /Undo/.test(r.toast as string) && /Auto-nest/.test(r.toast as string);
  await settle();
  r.nextStep = (await page.locator('[data-next-step]').first().textContent())?.trim();
  r.nextStepPlacementFirst = !((r.nextStep as string) ?? '').startsWith('Repair');
  await page.locator('.vp-toast-region').getByRole('button', { name: 'Undo' }).click(); await page.waitForTimeout(500);
  r.undoBringsMachineBack = await q<boolean>(`!/fuse/i.test(${B}.scene.getState().build.machineId)`);

  console.log(JSON.stringify(r, null, 1));
  const failed = Object.entries(r).filter(([, v]) => v === false).map(([k]) => k);
  if (failed.length) throw new Error(`workflow-2 failed: ${failed.join(', ')}`);
}
