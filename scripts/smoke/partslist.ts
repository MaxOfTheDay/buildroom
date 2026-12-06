/** Parts list: inline rename (double-click, F2, undo), right-click menu, resizable width, long names keep both ends. */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const names = () => q<string[]>(`Object.values(window.__buildroom.scene.getState().build.parts).map((p) => p.name)`);
  const out: Record<string, unknown> = {};
  const row = page.locator('.parts-col-list li').filter({ hasText: 'Knob' });
  await row.locator('button.name').dblclick();
  await page.locator('.parts-col-list input[data-slot=editable-name]').fill('Oddball Christmas Bauble large');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  out.renamed = (await names()).includes('Oddball Christmas Bauble large');
  out.keepsEnd = await q(`document.querySelector('.parts-col-list .nm-end')?.textContent ?? null`);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  out.undone = (await names()).includes('Knob');
  // F2 on the selection renames in the list; Esc cancels
  await page.locator('.parts-col-list li').filter({ hasText: 'Knob' }).locator('button.name').click();
  await page.locator('.viewport canvas').first().focus();
  await page.keyboard.press('F2');
  out.f2Opens = await page.locator('.parts-col-list input[data-slot=editable-name]').count() === 1;
  await page.keyboard.press('Escape');
  out.escCancels = (await names()).includes('Knob') && await page.locator('.parts-col-list input[data-slot=editable-name]').count() === 0;
  // right-click a row: the shared menu, Duplicate adds a copy
  await page.locator('.parts-col-list li').filter({ hasText: 'Knob' }).click({ button: 'right' });
  out.menu = await page.locator('[role=menu][aria-label="Actions for the selection"] [role=menuitem]').allTextContents();
  await page.getByRole('menuitem', { name: /^Duplicate/ }).click();
  await page.waitForTimeout(300);
  out.countShown = await page.locator('.parts-col-list li').filter({ hasText: 'Knob' }).locator('.q').textContent().catch(() => null);
  // resize: drag the edge 80 px wider, double-click resets
  const h = (await page.locator('.parts-col > .pane-handle[data-edge=right]').boundingBox())!;
  const w0 = await q<number>(`document.querySelector('.parts-col').getBoundingClientRect().width`);
  await page.mouse.move(h.x + 3, h.y + 100); await page.mouse.down(); await page.mouse.move(h.x + 83, h.y + 100, { steps: 5 }); await page.mouse.up();
  out.widened = Math.round(await q<number>(`document.querySelector('.parts-col').getBoundingClientRect().width`) - w0);
  await page.locator('.parts-col > .pane-handle[data-edge=right]').dblclick();
  out.resetWidth = Math.round(await q<number>(`document.querySelector('.parts-col').getBoundingClientRect().width`));
  return out;
}
