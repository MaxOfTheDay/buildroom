/**
 * A part is the shape, a copy is where one sits (src/core/model/scope.ts). With the sample build: a row click shows
 * "All 12 copies" and one hook's size (not the box around all twelve); one copy shows "Copy n of 12" with Select all
 * copies; Esc steps up copy → part → nothing; the card, status line and history say which copies a change touched.
 * The parts list marks a part with some copies selected (half-strength fill, count stays ×12) and lists its copies
 * under a chevron that shows on hover, focus, open or partly selected.
 * Adding the sample build again adds copies to its parts; "Add as new parts" numbers the names instead.
 * Run without --drop (it adds the sample build). SMOKE_SHOT_DIR saves screenshots.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const dir = process.env.SMOKE_SHOT_DIR;
  const shot = async (n: string) => { if (dir) await page.screenshot({ path: `${dir}/${n}.png` }); };
  const card = () => q<{ title: string; scope: string; size: string }>(`({ title: document.querySelector('.part-card-head')?.textContent ?? '', scope: document.querySelector('.part-scope')?.textContent ?? '', size: [...document.querySelectorAll('.part-card [data-slot=field], .part-card .field')].map((f) => f.textContent).find((t) => t.startsWith('Size')) ?? '' })`);
  const status = () => q<string>(`document.querySelector('.vp-hint')?.textContent ?? ''`);
  const sel = () => q<number>(`window.__buildroom.scene.getState().selection.length`);
  const out: Record<string, unknown> = {};
  await page.getByRole('button', { name: /sample build/i }).first().click();
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(3000);

  // the whole part from its row
  await page.locator('.parts-col-list li').filter({ hasText: 'Ornament hook' }).locator('button.name').click();
  await page.waitForTimeout(400);
  const whole = await card();
  out.whole = whole;
  out.wholeTitleIsTheName = whole.title.trim() === 'Ornament hook';
  out.wholeScope = whole.scope === 'All 12 copies';
  out.wholeStatus = (await status()).startsWith('Ornament hook (12 copies) selected');
  out.removeSaysPart = await q<boolean>(`[...document.querySelectorAll('.part-card button')].some((b) => b.getAttribute('aria-label') === 'Remove part')`);
  await shot('whole-part');

  // one copy (the third), as a viewport click gives
  await q(`(() => { const b = window.__buildroom; b.select([b.scene.getState().selection[2]]); })()`);
  await page.waitForTimeout(400);
  const one = await card();
  out.one = one;
  out.oneScope = one.scope.startsWith('Copy 3 of 12') && one.scope.includes('Select all copies');
  out.sizeIsOneCopy = one.size === whole.size;
  out.oneStatus = (await status()).startsWith('Copy 3 of Ornament hook selected');
  out.removeSaysCopy = await q<boolean>(`[...document.querySelectorAll('.part-card button')].some((b) => b.getAttribute('aria-label') === 'Remove copy')`);
  await shot('one-copy');
  // the other copies of the part get the faintest outline: shape tools change them too
  await page.waitForTimeout(300);
  out.outlined = await q<number>(`window.__buildroom.viewport().parts.outlinedCount()`);
  out.siblingsOutlined = out.outlined === 12;
  // the right-click menu: copy actions, then the part's (heading names how many copies they reach)
  await page.locator('canvas').first().focus();
  await page.keyboard.press('Shift+F10'); await page.waitForTimeout(400);
  const menu = await q<{ items: string[]; heading: string }>(`({ items: [...document.querySelectorAll('[role=menuitem]')].map((m) => m.textContent), heading: document.querySelector('[data-slot=dropdown-menu-label]')?.textContent ?? '' })`);
  out.menu = menu;
  out.menuHeading = menu.heading === 'Ornament hook · all 12 copies';
  out.menuRemoveCopy = menu.items.some((t) => t.startsWith('Remove copy'));
  out.menuSelectAll = menu.items.includes('Select all copies');
  await shot('menu');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  out.menuEscKeepsSelection = await sel() === 1; // Esc closes the menu only, it does not step up or deselect
  // the list: the part row says some of its copies are selected; its copies open from the chevron only
  const hookRow = page.locator('.parts-col-list li:not(.copy)').filter({ hasText: 'Ornament hook' });
  out.rowSome = await hookRow.evaluate((li) => li.hasAttribute('data-partly') && !li.hasAttribute('data-selected') && li.querySelector('.q')?.textContent === '×12'
    && getComputedStyle(li).boxShadow === 'none' && getComputedStyle(li).backgroundColor !== 'rgba(0, 0, 0, 0)');
  // the chevron is drawn on a partly selected row, and not on a row at rest
  out.chevronSome = await hookRow.locator('.twisty').evaluate((b) => getComputedStyle(b).opacity === '1');
  await page.mouse.move(900, 880);
  out.chevronRest = await page.locator('.parts-col-list li:not(.copy):not([data-partly])').filter({ hasText: 'Candy cane' }).locator('.twisty').evaluate((b) => getComputedStyle(b).opacity === '0');
  out.listClosed = await page.locator('.parts-col-list li.copy').count() === 0;
  await hookRow.getByRole('button', { name: 'Show copies' }).click();
  await page.waitForTimeout(200);
  out.copyRows = await page.locator('.parts-col-list li.copy').count() === 12;
  out.copyRowPicked = (await page.locator('.parts-col-list li.copy[data-selected]').textContent())?.trim() === 'Copy 3';
  await shot('list-open');
  await page.locator('.parts-col-list li.copy').filter({ hasText: 'Copy 5' }).getByRole('button', { name: 'Copy 5' }).click();
  await page.waitForTimeout(200);
  out.copyRowSelects = (await card()).scope.startsWith('Copy 5 of 12');
  await hookRow.getByRole('button', { name: 'Hide copies' }).click();
  await q(`(() => { const b = window.__buildroom, s = b.scene.getState(); const hook = Object.values(s.build.parts).find((p) => p.name === 'Ornament hook'); b.select([Object.values(s.build.instances).filter((i) => i.partId === hook.id)[2].id]); })()`);
  await page.waitForTimeout(200);

  // Esc steps up: copy → all copies → nothing
  await page.locator('canvas').first().focus();
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  out.escToPart = await sel() === 12;
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  out.escToNothing = await sel() === 0;

  // Select all copies from the card's line
  await q(`(() => { const b = window.__buildroom, s = b.scene.getState(); const hook = Object.values(s.build.parts).find((p) => p.name === 'Ornament hook'); b.select([Object.values(s.build.instances).find((i) => i.partId === hook.id).id]); })()`);
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Select all copies' }).click();
  await page.waitForTimeout(200);
  out.linkSelectsAll = await sel() === 12;

  // history says which copies: lock one copy
  await q(`(() => { const b = window.__buildroom; b.select([b.scene.getState().selection[1]]); })()`);
  await page.waitForTimeout(200);
  await page.keyboard.press('l'); await page.waitForTimeout(400);
  const hist = await q<string[]>(`window.__buildroom.scene.getState().historyLabels.map((h) => h.label)`);
  out.history = hist.at(-1);
  out.historyNamesTheCopy = hist.at(-1) === 'Lock copy 2 of Ornament hook';

  // a shape tool says it reaches every copy
  await page.keyboard.press('r'); await page.waitForTimeout(400);
  const head = await q<string>(`document.querySelector('.inspector-head h2')?.textContent ?? ''`);
  out.toolHead = head;
  out.toolSaysAllCopies = /all 12 copies/.test(head);
  await shot('scale-one-copy');
  await page.keyboard.press('Escape');

  // the sample build again: identical parts join as copies (no twin rows), and the toast offers new parts instead
  const counts = () => q<{ parts: number; copies: number; names: string[] }>(`(() => { const b = window.__buildroom.scene.getState().build; return { parts: Object.keys(b.parts).length, copies: Object.keys(b.instances).length, names: Object.values(b.parts).map((p) => p.name) }; })()`);
  const before = await counts();
  await q(`window.__buildroom.select([])`);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Add sample build' }).click();
  await page.waitForFunction((n) => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > n, before.copies, { timeout: 30000 });
  await page.waitForTimeout(800);
  const again = await counts();
  out.again = { before: [before.parts, before.copies], after: [again.parts, again.copies] };
  out.joinedAsCopies = again.parts === before.parts && again.copies === before.copies * 2;
  out.history = (await q<string[]>(`window.__buildroom.scene.getState().historyLabels.map((h) => h.label)`)).at(-1);
  const offer = page.getByRole('button', { name: 'Add as new parts' });
  out.offer = await offer.count() === 1;
  await shot('added-again');
  await offer.click();
  await page.waitForFunction((n) => Object.keys((window as any).__buildroom.scene.getState().build.parts).length > n, before.parts, { timeout: 30000 });
  await page.waitForTimeout(800);
  const asNew = await counts();
  out.asNewParts = asNew.parts === before.parts * 2 && asNew.copies === before.copies * 2;
  out.namesUnique = new Set(asNew.names).size === asNew.names.length && asNew.names.includes('Ornament hook 2');
  return out;
}
