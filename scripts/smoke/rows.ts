/**
 * Rows (docs/design-system.md "Rows"): a lit row is one target. Adds the sample build plus Fragile snowflake and Bell in
 * inches (two thin-wall parts make an issue group), then checks every row in the parts list, the Issues panel and
 * Validate: a click anywhere but the row's own controls reaches the row (no dead strip), the group head opens from
 * its middle, nothing else lights up on hover, each list is one Tab stop with the arrow keys, right-click on an issue
 * offers its fix, hovering an issue lights its part. Run without --drop. SMOKE_SHOT_DIR saves screenshots.
 */
import type { Page } from 'playwright-core';
import { openIssues } from './open-issues';

/** Each row's middle line every 4 px: what a click there reaches (React onClick, native control) and the share that reaches nothing. */
const PROBE = `(row) => {
  const r = row.getBoundingClientRect(), y = r.top + r.height / 2;
  const props = (el) => { const k = Object.keys(el).find((k) => k.startsWith('__reactProps')); return k ? el[k] : {}; };
  const reach = (el) => { for (let e = el; e; e = e.parentElement) {
      if (props(e).onClick || e.matches('button, a[href], input, [role=menuitem]')) return e;
      if (e === row) return null; } return null; };
  let dead = 0, n = 0;
  for (let x = r.left + 2; x < r.right - 2; x += 4) {
    const hit = document.elementFromPoint(x, y);
    if (!hit || !row.contains(hit)) continue;
    n++; if (!reach(hit)) dead++;
  }
  return n ? Math.round(100 * dead / n) : 0;
}`;

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const dir = process.env.SMOKE_SHOT_DIR;
  const shot = async (n: string) => { if (dir) await page.screenshot({ path: `${dir}/${n}.png` }); };
  const sel = () => q<number>(`window.__buildroom.scene.getState().selection.length`);
  // the sample build, then two thin-wall samples from the gallery
  await page.getByRole('button', { name: /sample build/i }).first().click();
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.locator('.parts-col header').getByRole('button', { name: 'Add' }).click();
  await page.getByRole('menuitem', { name: /browse sample/i }).click();
  await page.locator('.sample-card', { hasText: 'Fragile snowflake' }).click();
  await page.locator('.sample-card', { hasText: 'Bell in inches' }).click();
  await page.getByRole('button', { name: /^Add 2 parts$/ }).click();
  // a stricter minimum wall so several parts share one Thin walls group (the bell's walls wait for its units)
  await q(`window.__buildroom.run('build.setSettings', { minWall: 3 })`);
  await page.waitForFunction(() => (window as any).__buildroom.issues.getState().issues.filter((i: any) => i.title === 'Thin walls').length >= 2, null, { timeout: 40000 });
  await page.waitForTimeout(1500);
  await q(`document.querySelectorAll('.vp-toast-region > *').forEach((e) => e.remove())`);
  await openIssues(page);
  await page.waitForTimeout(500);

  // the group head opens from a click in its empty middle (the case that started the rule)
  const head = page.locator('[data-slot=issue-group] > .list-row').first();
  const hb = (await head.boundingBox())!;
  await page.mouse.click(hb.x + hb.width * 0.6, hb.y + hb.height / 2);
  await page.waitForTimeout(300);
  out.groupOpensFromItsMiddle = await q<boolean>(`!!document.querySelector('[data-slot=issue-group][data-open]')`);
  // the hook's copies open from the chevron, so copy rows are probed too
  const hook = page.locator('.parts-col-list li', { hasText: 'Ornament hook' }).first();
  await hook.hover(); await hook.locator('[data-row-toggle]').click();
  await page.waitForTimeout(300);
  await page.mouse.move(5, 5);

  // no dead strip on any lit row, and the arrow cursor on all of them
  const probe = async () => q<{ rows: number; dead: string[]; hand: number }>(`(() => { const p = ${PROBE};
    const rows = [...document.querySelectorAll('[data-slot=list-row]:not([data-static])')].filter((r) => r.offsetParent);
    return { rows: rows.length, dead: rows.map((r) => [r.textContent.slice(0, 30), p(r)]).filter(([, d]) => d > 0).map(([t, d]) => t + ' ' + d + '%'),
      hand: rows.filter((r) => getComputedStyle(r).cursor === 'pointer').length }; })()`);
  const lists = await probe();
  out.lists = lists;
  out.everyRowIsOneTarget = lists.rows > 20 && lists.dead.length === 0;
  out.arrowCursor = lists.hand === 0;
  await shot('rows-lists');

  // nothing but a row lights up as a row: hover every list item in the panes and compare its fill
  out.litNonRows = await (async () => {
    const items = await page.locator('.parts-col li, .tray li, .panel li, .tray-list li').all();
    const bad: string[] = [];
    for (const it of items.slice(0, 60)) {
      if (!(await it.isVisible())) continue;
      const isRow = await it.evaluate((e) => e.matches('[data-slot=list-row]') || !!e.querySelector(':scope > [data-slot=list-row]'));
      if (isRow) continue;
      const before = await it.evaluate((e) => getComputedStyle(e).backgroundColor);
      await it.hover({ position: { x: 3, y: 3 } }).catch(() => {});
      const after = await it.evaluate((e) => getComputedStyle(e).backgroundColor);
      if (before !== after) bad.push((await it.textContent())!.slice(0, 30));
    }
    return bad;
  })();
  out.onlyRowsLightUp = (out.litNonRows as string[]).length === 0;

  // keyboard: one Tab stop per list, arrows between rows, Right/Left open and close, Enter selects
  out.partsTabStops = await q<number>(`[...document.querySelectorAll('.parts-col-list button, .parts-col-list [tabindex]')].filter((e) => e.tabIndex >= 0).length`);
  out.issuesTabStops = await q<number>(`[...document.querySelectorAll('.tray-list button, .tray-list [tabindex]')].filter((e) => e.tabIndex >= 0).length`);
  out.oneTabStopPerList = out.partsTabStops === 1 && out.issuesTabStops === 1;
  await hook.locator('[data-row-toggle]').click(); // closed again
  await page.locator('.parts-col-list [data-row-main]').first().focus();
  const focused = () => q<string>(`document.activeElement?.closest('[data-slot=list-row]')?.textContent ?? ''`);
  const first = await focused();
  await page.keyboard.press('ArrowDown');
  out.arrowDownMoves = (await focused()) !== first;
  while (!(await focused()).includes('Ornament hook')) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150);
  out.rightOpensCopies = await hook.locator('[data-row-toggle]').getAttribute('aria-expanded') === 'true';
  await page.keyboard.press('ArrowRight');
  out.rightStepsIn = (await focused()).startsWith('Copy 1');
  await page.keyboard.press('ArrowLeft');
  out.leftStepsOut = (await focused()).includes('Ornament hook');
  await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(150);
  out.leftCloses = await hook.locator('[data-row-toggle]').getAttribute('aria-expanded') === 'false';
  await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  out.enterSelects = (await sel()) === 12;
  await shot('rows-keyboard');

  // a click on the ×12 count selects the part (it used to be dead)
  await q(`window.__buildroom.select([])`);
  await hook.locator('.q').click(); await page.waitForTimeout(200);
  out.countClickSelects = (await sel()) === 12;

  // right-click on an issue row: the issue is shown and its fix leads the menu
  const unitsRow = page.locator('.tray-list .issue-row', { hasText: 'Possibly wrong units' }).first();
  await unitsRow.click({ button: 'right', position: { x: 200, y: 10 } }); await page.waitForTimeout(300);
  out.issueMenu = await q<string[]>(`[...document.querySelectorAll('[role=menu] [role=menuitem]')].slice(0, 3).map((m) => m.textContent)`);
  out.issueMenuLeadsWithFix = /^Set (file units|units of)/.test((out.issueMenu as string[])[0] ?? ''); // the fix, named with its part ("Fix buttons")
  await shot('rows-issue-menu');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  // hovering an issue lights its part in the 3D view, as the parts list does
  await unitsRow.hover({ position: { x: 200, y: 10 } }); await page.waitForTimeout(150);
  out.issueHoverLightsPart = await q<boolean>(`(() => { const h = window.__buildroom.hover?.getState?.() ?? {}; return !!(h.instance || h.part); })()`);
  await page.mouse.move(5, 5);

  // Validate: checks state facts (no fill), their issues are rows like the panel's
  await page.keyboard.press('Alt+3'); await page.waitForTimeout(1200);
  out.validate = await probe();
  out.validateRowsOneTarget = (out.validate as { dead: string[] }).dead.length === 0;
  out.checksStatic = await q<boolean>(`[...document.querySelectorAll('.checks > [data-slot=list-row]')].every((r) => r.hasAttribute('data-static'))`);
  await shot('rows-validate');
  return out;
}
