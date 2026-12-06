/**
 * Issues panel rules (docs/design-system.md, "Issues panel"): one header line in the same place and height in
 * every stage, counts always shown (zero quietly); the list is closed until asked for and a new error does not open it; a count opens the list
 * filtered to that severity. Run with fixtures dropped (CI: 8 clean STLs, one thin-wall warning).
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const br = (f: string) => page.evaluate(f);
  const head = () => page.evaluate(() => {
    const t = document.querySelector('section.tray');
    const h = t?.querySelector('.tray-head')?.getBoundingClientRect();
    return t && h ? { top: Math.round(h.top), height: Math.round(h.height), text: t.querySelector('.tray-head')?.textContent ?? '', open: !!document.querySelector('.tray-list') } : null;
  });
  await page.waitForFunction(() => (window as any).__buildroom.issues.getState().issues.length > 0, null, { timeout: 30000 });
  const r: Record<string, unknown> = {};
  const seen: Record<string, ReturnType<typeof head> extends Promise<infer T> ? T : never> = {};
  for (const s of ['inspect', 'place', 'validate', 'export']) { await br(`window.__buildroom.setStage('${s}')`); await page.waitForTimeout(400); seen[s] = await head(); }
  const all = Object.values(seen);
  r.inEveryStage = all.every(Boolean);
  r.samePlace = all.every((h) => h && h.top === all[0]!.top && h.height === all[0]!.height);
  r.closedByDefault = all.every((h) => h && !h.open);
  r.countsInHeader = await page.evaluate(() => { const items = [...document.querySelectorAll('section.tray .tray-head [role=radio]')].map((b) => b.getAttribute('aria-label')); return items.includes('0 errors') && items.includes('1 warning'); });
  // a new error (two copies on top of each other) changes the counts, not the panel
  await br(`(async () => { const b = window.__buildroom; b.setStage('place'); const ids = Object.keys(b.scene.getState().build.instances); b.select(ids); const m = Array.from(b.scene.getState().build.instances[ids[0]].transform); m[12] += 3; await b.run('instances.move', { transforms: { [ids[1]]: m } }); })()`);
  await page.waitForFunction(() => (window as any).__buildroom.issues.getState().counts.error > 0, null, { timeout: 30000 });
  await page.waitForTimeout(400);
  const afterError = await head();
  r.newErrorKeepsItClosed = !!afterError && !afterError.open && await page.locator('section.tray [role=radio][aria-label$="error"], section.tray [role=radio][aria-label$="errors"]').first().getAttribute('aria-label') !== '0 errors';
  // a count opens the list, showing only that severity
  await page.getByRole('radio', { name: /error/ }).first().click();
  await page.waitForTimeout(300);
  r.countOpensFiltered = await page.evaluate(() => { const rows = [...document.querySelectorAll('.tray-list [data-slot=issue-list] > li')]; return rows.length > 0 && rows.every((li) => li.getAttribute('data-severity') === 'error'); });
  r.headerTexts = Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v?.text]));
  return r;
}
