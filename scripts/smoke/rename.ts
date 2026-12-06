/**
 * One way to edit a name (EditableName): the part card, the parts list and the build name all start editing on
 * double-click (and F2 / ✎ / palette), Enter renames as one undo step, Esc reverts, leaving the field keeps the name.
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const names = () => q<string[]>(`Object.values(window.__buildroom.scene.getState().build.parts).map((p) => p.name)`);
  const buildName = () => q<string>(`window.__buildroom.scene.getState().build.name`);
  const field = (scope: string) => page.locator(`${scope} input[data-slot=editable-name]`);
  const out: Record<string, unknown> = {};

  // part card: double-click the heading (Max's report: only the ✎ worked there)
  await page.locator('.parts-col-list li').filter({ hasText: 'Knob' }).locator('button.name').click();
  const card = page.locator('.part-card-head');
  await card.locator('button[data-slot=editable-name]').dblclick();
  out.cardDblClickOpens = await field('.part-card-head').count() === 1;
  await field('.part-card-head').fill('Knob card');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  out.cardRenamed = (await names()).includes('Knob card');
  // F2 on the name opens the same field (no ✎ on the card: journey review Q8); Esc reverts
  await card.locator('button[data-slot=editable-name]').focus(); await page.keyboard.press('F2');
  out.f2Opens = await field('.part-card-head').count() === 1;
  await field('.part-card-head').fill('Nope');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  out.cardEscReverts = (await names()).includes('Knob card') && await field('.part-card-head').count() === 0;
  out.selectionKept = await q<number>(`window.__buildroom.scene.getState().selection.length`) > 0;

  // parts list: double-click, leaving the field keeps the name
  await page.locator('.parts-col-list li').filter({ hasText: 'Knob card' }).locator('button.name').dblclick();
  await field('.parts-col-list').fill('Knob list');
  await page.locator('.parts-col > header h2').click();
  await page.waitForTimeout(200);
  out.listBlurKeeps = (await names()).includes('Knob list');

  // build name: click and double-click both open it; Esc reverts; Enter renames
  const before = await buildName();
  await page.locator('.buildname button[data-slot=editable-name]').dblclick();
  out.buildOpens = await field('.buildname').count() === 1;
  await field('.buildname').fill('Ignored');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  out.buildEscReverts = (await buildName()) === before;
  await page.locator('.buildname button[data-slot=editable-name]').click();
  await field('.buildname').fill('Tray 7');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  out.buildRenamed = (await buildName()) === 'Tray 7';

  // palette "Rename build" opens the same field
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Rename build');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  out.paletteOpens = await field('.buildname').count() === 1;
  await page.keyboard.press('Escape');

  // one undo step per rename
  await page.locator('.viewport canvas').first().focus();
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  out.undoOneStep = (await buildName()) === before;
  await page.screenshot({ path: '/tmp/rename.png' });
  return out;
}
