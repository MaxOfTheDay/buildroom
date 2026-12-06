/**
 * Journey review quick wins (Q3–Q8): Colour by stays as chosen (one default, remembered, an issue row doesn't flip
 * it), the machine list opens on the current machine with Generic last, one control per choice (the card's units row
 * points at File units, no Lock in Transform, one copy scaled from Scale part), one focus ring on a list row, hints
 * on their words (no ✎, ⓘ only for jargon). Runs on the sample build (no --drop).
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  const r: Record<string, unknown> = {};
  const settle = () => page.waitForFunction(`(() => { const s = window.__buildroom.issues.getState(); return s.pending === 0 && s.measuring === 0 && !s.checkingPlacement; })()`, null, { timeout: 120000 }).then(() => page.waitForTimeout(400));
  const colour = () => q<string>(`window.__buildroom.issues.getState().colour`);
  const pick = (name: string) => q(`(() => { const b = window.__buildroom, s = b.scene.getState().build; b.select(Object.values(s.instances).filter((i) => s.parts[i.partId].name === ${JSON.stringify(name)}).slice(0, 1).map((i) => i.id)); })()`);
  r.defaultIssues = (await colour()) === 'issues';
  await page.getByRole('button', { name: /^Try the sample build/ }).click();
  await page.waitForFunction(`Object.keys(window.__buildroom.scene.getState().build.instances).length > 0`, null, { timeout: 30000 });
  await settle();

  // Q5: Plain is kept on the device and an issue row shows its issue without changing it
  await page.getByRole('button', { name: /^Colour by/ }).click();
  await page.getByRole('menuitemradio', { name: /^Plain/ }).or(page.getByRole('menuitem', { name: /^Plain/ })).first().click();
  r.plainRemembered = await q<boolean>(`JSON.parse(localStorage.getItem('buildroom.settings') ?? '{}').colourBy === 'plain'`);
  await pick('Cracked bauble'); await page.waitForTimeout(300);
  await page.locator('.part-card .issue-row-title').first().click(); await page.waitForTimeout(300);
  r.issueRowKeepsColour = (await colour()) === 'plain' && !!(await q<string>(`window.__buildroom.issues.getState().focused ?? ''`));

  // Q4: the machine list opens on the current machine (highlighted), Generic last
  await page.getByRole('button', { name: /^Machine:/ }).click(); await page.waitForTimeout(500);
  r.machineListOnCurrent = await q<boolean>(`(() => { const s = document.querySelector('[data-slot=command-item][data-selected=true]'); return !!s && s === document.querySelector('[data-machine-current=true]'); })()`);
  r.genericLast = await q<boolean>(`(() => { const h = [...document.querySelectorAll('[cmdk-group-heading]')].map((x) => x.textContent); return /Generic/.test(h[h.length - 1] ?? ''); })()`);
  await page.keyboard.press('Escape');

  // Q6: the card's units row has no button of its own (File units is the control); a click on it focuses the field
  await pick('Bell in inches'); await page.waitForTimeout(400);
  const card = page.locator('.part-card');
  r.unitsRowNoButton = (await card.getByRole('button', { name: 'Set file units' }).count()) === 0;
  await card.locator('.issue-row-title', { hasText: /units/i }).first().click(); await page.waitForTimeout(400);
  r.unitsRowFocusesField = await q<boolean>(`document.activeElement?.closest('[data-slot=field]')?.textContent?.includes('File units') ?? false`);
  // no Lock button in Transform (Lock is on the card and in the menu)
  await q(`window.__buildroom.setStage('place')`); await pick('Star topper'); await page.waitForTimeout(300);
  await page.locator('canvas').first().focus(); await page.keyboard.press('w'); await page.waitForTimeout(300);
  r.transformNoLock = (await page.locator('section[aria-label=Transform]').getByRole('button', { name: /^(Lock|Unlock)$/ }).count()) === 0
    && (await page.getByText('Scale this copy only').count()) === 0;
  await page.keyboard.press('v');
  // one copy scaled from Scale part › This copy only: previewed, then only that copy changes
  await page.locator('canvas').first().focus(); await page.keyboard.press('r');
  await page.getByRole('radio', { name: 'This copy only' }).click();
  await page.getByLabel('Scale X in percent').fill('150'); await page.keyboard.press('Enter');
  await page.waitForFunction(`window.__buildroom.scene.getState().preview?.commandId === 'instances.scale'`, null, { timeout: 30000 });
  r.copyPreviewMessage = await q<string>(`window.__buildroom.scene.getState().preview?.message ?? ''`);
  await page.getByRole('button', { name: /^Apply/ }).click(); await page.waitForTimeout(600);
  r.copyScaled = await q<boolean>(`(() => { const s = window.__buildroom.scene.getState().build; const c = Object.values(s.instances).filter((i) => s.parts[i.partId].name === 'Star topper'); const sx = (i) => Math.hypot(i.transform[0], i.transform[1], i.transform[2]); return c.length === 2 && c.filter((i) => Math.abs(sx(i) - 1.5) < 1e-3).length === 1 && c.filter((i) => Math.abs(sx(i) - 1) < 1e-3).length === 1; })()`);

  // Q7: a clicked row, then a key: one ring (on the row), none on the name inside it
  await q(`window.__buildroom.setStage('inspect')`); await page.waitForTimeout(300);
  await page.locator('.parts-col-list li').filter({ hasText: 'Candy cane' }).locator('[data-row-main]').click();
  await page.keyboard.press('Shift'); await page.waitForTimeout(200);
  r.oneRing = await q<boolean>(`(() => { const a = document.activeElement; return !!a?.matches('[data-row-main]') && getComputedStyle(a).outlineStyle === 'none'; })()`);

  // Q8: no ✎ on the card; File units explains itself on its label; ⓘ left only for jargon
  r.noPencil = (await card.getByRole('button', { name: /^Rename/ }).count()) === 0;
  await pick('Bell in inches'); await page.waitForTimeout(300);
  r.unitsHintOnLabel = (await card.locator('[data-slot=field]', { hasText: 'File units' }).locator('.hint-text').count()) === 1
    && (await card.locator('[data-slot=field]', { hasText: 'File units' }).locator('button.hint').count()) === 0;
  await q(`window.__buildroom.setStage('export')`); await page.waitForTimeout(400);
  r.checksNoInfoIcons = (await page.locator('aside.panel section[aria-label=Checks] button.hint').count()) === 0;
  await q(`window.__buildroom.setStage('place')`); await page.waitForTimeout(400);
  r.spacingKeepsInfo = (await page.locator('aside.panel [data-slot=field]', { hasText: 'Minimum spacing' }).locator('button.hint').count()) <= 1;

  console.log(JSON.stringify(r, null, 1));
  const failed = Object.entries(r).filter(([, v]) => v === false).map(([k]) => k);
  if (failed.length) throw new Error(`quick wins failed: ${failed.join(', ')}`);
}
