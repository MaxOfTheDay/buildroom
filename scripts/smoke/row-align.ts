/**
 * Row anatomy (docs/design-system.md, "Row anatomy"): every one-line row reads on one baseline and one middle. On the
 * sample build with a wide spacing (so "Too close" is a group of pairs), with the Issues list and a group open, a
 * part's copies open, a part selected, the Export checks, the right-click menu, the history and the palette, it
 * measures every flex row on screen (`ALIGN_PROBE`): a title and its muted meta share a baseline, icons, chevrons,
 * marks and buttons sit on the row's middle, the text's optical middle too (1 px); a row that wraps keeps them on
 * its first line. It also checks the group counts
 * copies, not pairs. Fails on the old group row, whose chevron inside the title lifted "Too close" 2.4 px above
 * "17 copies". Run without --drop. SMOKE_SHOT_DIR saves screenshots.
 */
import type { Page } from 'playwright-core';
import { openIssues } from './open-issues';
import { ALIGN_PROBE } from './align-probe';

type Finding = { kind: string; where: string; row: string; delta: number; detail: string };

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const dir = process.env.SMOKE_SHOT_DIR;
  const findings: Finding[] = [];
  const measure = async (state: string) => {
    if (dir) await page.screenshot({ path: `${dir}/row-align-${state}.png` });
    for (const f of await q<Finding[]>(`(${ALIGN_PROBE})('flex-lines', 1)`)) findings.push({ ...f, where: `${state}: ${f.where}` });
    // rows that wrap in a narrow pane keep their icon and fix on the first line (taller than one line, so judged here)
    for (const f of await q<Finding[]>(`(${ALIGN_PROBE})('.list-row, .export-list > li', 1)`)) if (f.kind === 'first-line') findings.push({ ...f, where: `${state}: ${f.where}` });
  };
  await page.getByRole('button', { name: /sample build/i }).first().click();
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await q(`window.__buildroom.run('build.setSettings', { spacing: 25 })`);
  await page.waitForFunction(() => (window as any).__buildroom.issues.getState().issues.filter((i: any) => i.kind === 'spacing').length >= 4, null, { timeout: 40000 });
  await page.waitForTimeout(1500);
  await q(`document.querySelectorAll('.vp-toast-region > *').forEach((e) => e.remove())`);
  await openIssues(page);
  await page.locator('[data-slot=issue-group]', { hasText: 'Too close' }).locator('> .list-row').click();
  await page.waitForTimeout(300);
  const hook = page.locator('.parts-col-list li', { hasText: 'Ornament hook' }).first();
  await hook.hover(); await hook.locator('[data-row-toggle]').click(); await page.mouse.move(700, 400);
  await page.waitForTimeout(300);

  // the group counts copies: a pair names two, and one copy in two pairs is one copy
  const counts = await q<{ pairs: number; copies: number; summary: string; fix: string }>(`(() => {
    const iss = window.__buildroom.issues.getState().issues.filter((i) => i.kind === 'spacing');
    const head = [...document.querySelectorAll('[data-slot=issue-group]')].find((g) => g.textContent.includes('Too close'));
    return { pairs: iss.length, copies: new Set(iss.flatMap((i) => [i.instanceId, ...(i.others ?? [])])).size,
      summary: head.querySelector('.issue-row-muted').textContent, fix: head.querySelector('.issue-row-action').textContent }; })()`);
  out.counts = counts;
  out.groupCountsCopies = counts.summary === `${counts.copies} copies` && counts.pairs !== counts.copies;
  // icons in one column: the group's status icon stands under the plain rows' icons, its rows start under its title
  const cols = await q<{ icons: number[]; title: number; nested: number }>(`(() => {
    const list = document.querySelector('.tray-list [data-slot=issue-list]') ?? document.querySelector('[data-slot=issue-list]');
    const x = (e) => Math.round(e.getBoundingClientRect().left);
    const top = [...list.querySelectorAll(':scope > .issue-row, :scope > .issue-group > .issue-row')];
    const g = list.querySelector(':scope > .issue-group');
    return { icons: top.map((r) => x(r.querySelector('[data-slot=severity-icon]'))),
      title: x(g.querySelector('.issue-row-title')), nested: x(g.querySelector('.issue-row.nested .issue-row-title')) }; })()`);
  out.columns = cols;
  out.iconsInOneColumn = new Set(cols.icons).size === 1;
  out.groupRowsUnderTitle = Math.abs(cols.title - cols.nested) <= 1;
  // one size per piece: every list row 28 px (one line), status icons in rows 14 px
  out.sizes = await q<{ heights: number[]; icons: number[] }>(`(() => {
    const vis = (e) => e.getBoundingClientRect().height > 0;
    const rows = [...document.querySelectorAll('.parts-col-list > li, .tray-list .issue-row')].filter(vis);
    return { heights: [...new Set(rows.map((r) => Math.round(r.getBoundingClientRect().height)))],
      icons: [...new Set([...document.querySelectorAll('.parts-col-list .sev svg, .tray-list .issue-row [data-slot=severity-icon]')].filter(vis).map((i) => Math.round(i.getBoundingClientRect().height)))] }; })()`);
  out.oneRowHeight = (out.sizes as { heights: number[] }).heights.join() === '28';
  out.oneIconSize = (out.sizes as { icons: number[] }).icons.join() === '14';
  await measure('lists');

  await hook.click(); await page.waitForTimeout(500);
  await measure('selected');
  // one content edge per pane: section heads and a tool's header start where the field labels do (a stray
  // `.parts-col header` rule once pushed both 30 px in)
  const edge = (sel: string) => q<number | null>(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return e ? Math.round(e.getBoundingClientRect().left) : null; })()`);
  await page.keyboard.press('w'); await page.waitForTimeout(400);
  const label = await edge('.parts-col-inspector [data-slot=field] label, .parts-col-inspector .ui-field-label, .parts-col-inspector label');
  const sectionHead = await edge('.parts-col-inspector .ui-section-head');
  await page.keyboard.press('r'); await page.waitForTimeout(800);
  const toolHead = await edge('.parts-col-inspector .inspector-head');
  out.paneEdges = { label, sectionHead, toolHead };
  out.oneContentEdge = label !== null && sectionHead === label && toolHead !== null && Math.abs(toolHead - label) <= 2; // the back button's box may sit on the pane inset
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.keyboard.press('v'); await page.waitForTimeout(300);
  await page.keyboard.press('Alt+3'); await page.waitForTimeout(1200);
  await measure('checks');
  await page.keyboard.press('Alt+1'); await page.waitForTimeout(600);
  const menu = async (state: string, open: () => Promise<unknown>) => { await open(); await page.waitForTimeout(400); await measure(state); await page.keyboard.press('Escape'); await page.waitForTimeout(300); };
  await menu('row-menu', () => page.locator('.parts-col-list li', { hasText: 'Candy cane' }).first().click({ button: 'right' }));
  await menu('history', () => page.getByRole('button', { name: /history/i }).first().click());
  await menu('palette', () => page.keyboard.press('Control+k'));

  out.findings = findings.slice(0, 20);
  out.everyRowOnOneLine = findings.length === 0;
  return out;
}
