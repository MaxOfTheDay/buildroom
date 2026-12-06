/**
 * Hide, isolate, show all (design-system rule 19): the eye sits in a reserved column (showing it moves nothing),
 * a hidden copy can't be picked or box-selected, the viewport says how many are hidden, and H / Shift+H / Alt+H
 * work. Hiding is a view state: no undo entry.
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  await page.getByRole('button', { name: 'Add' }).click();
  await page.getByRole('menuitem', { name: 'Sample build' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.parts-col-list li').length > 2, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const br = () => page.evaluate(() => { const b = (window as any).__buildroom; const s = b.scene.getState();
    return { hidden: [...b.visibility.getState().hidden], sel: s.selection, canUndo: s.canUndo, hist: s.historyLabels.length, n: Object.keys(s.build.instances).length }; });
  const row = page.locator('.parts-col-list li').first();
  const eye = row.locator('.eye');
  const nameW = () => row.locator('button.name').evaluate((e) => e.getBoundingClientRect().width);
  const op = () => eye.evaluate((e) => getComputedStyle(e).opacity);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(200);
  const w0 = await nameW();
  out.eyeQuietAtRest = (await op()) === '0';
  await row.locator('button.name').hover();
  await page.waitForTimeout(250);
  out.eyeOnHover = (await op()) === '1';
  out.hoverMovesNothing = Math.abs((await nameW()) - w0) < 0.5;

  // the part's screen spot, to check it can't be picked once hidden
  await row.locator('button.name').click();
  const before = await br();
  const spot = await page.evaluate(() => {
    const b = (window as any).__buildroom; const vp = b.viewport(); const box = b.interaction().selectionBox();
    const c = box.getCenter(box.min.clone()).project(vp.camera); const r = vp.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (c.x + 1) / 2 * r.width, y: r.top + (1 - c.y) / 2 * r.height };
  });
  const pickAt = () => page.evaluate(({ x, y }) => (window as any).__buildroom.interaction().pick(x, y) ?? null, spot);
  const pickedBefore = await pickAt();
  await eye.click();
  await page.waitForTimeout(300);
  const after = await br();
  out.eyeHidesPart = after.hidden.length > 0 && before.sel.every((id: string) => after.hidden.includes(id));
  out.hiddenLeavesSelection = after.sel.length === 0;
  out.noUndoEntry = after.hist === before.hist;
  out.hiddenCantBePicked = pickedBefore !== null && !after.hidden.includes(await pickAt());
  out.eyeStaysWhileHidden = (await row.getAttribute('class'))?.includes('off') && (await page.mouse.move(5, 5), await page.waitForTimeout(200), await op()) === '1';
  const chip = page.locator('.vp-hidden');
  out.chipSays = await chip.textContent();
  out.chipShown = (await chip.count()) === 1 && /\d+ hidden/.test(out.chipSays as string);
  await chip.getByRole('button', { name: 'Show all' }).click();
  await page.waitForTimeout(200);
  out.showAllClears = (await br()).hidden.length === 0 && (await chip.count()) === 0;

  // keys: Shift+H isolates the selection, Alt+H shows all, H hides
  await row.locator('button.name').click();
  await page.locator('canvas').first().focus();
  await page.keyboard.press('Shift+H');
  await page.waitForTimeout(200);
  let s = await br();
  out.shiftHIsolates = s.hidden.length === s.n - s.sel.length && s.sel.every((id: string) => !s.hidden.includes(id));
  await page.keyboard.press('Alt+H');
  await page.waitForTimeout(200);
  out.altHShowsAll = (await br()).hidden.length === 0;
  await page.keyboard.press('h');
  await page.waitForTimeout(200);
  s = await br();
  out.hHides = s.hidden.length > 0 && s.sel.length === 0;
  await page.keyboard.press('Alt+H');
  return out;
}
