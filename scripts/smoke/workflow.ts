/**
 * Journey review workflow fixes W9, W10, W12: a placement problem marks the copy row, not the part (shape problems
 * mark the part); showing an issue frames the part with room around it; a duplicate lands next to its original.
 * Runs on the sample build (no --drop).
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  const r: Record<string, unknown> = {};
  const B = 'window.__buildroom';
  const settle = () => page.waitForFunction(`(() => { const s = ${B}.issues.getState(); return s.pending === 0 && s.measuring === 0 && !s.checkingPlacement; })()`, null, { timeout: 120000 }).then(() => page.waitForTimeout(400));
  const copiesOf = (name: string) => `Object.values(${B}.scene.getState().build.instances).filter((i) => ${B}.scene.getState().build.parts[i.partId].name === ${JSON.stringify(name)})`;
  await page.getByRole('button', { name: /^Try the sample build/ }).click();
  await page.waitForFunction(`Object.keys(${B}.scene.getState().build.instances).length > 0`, null, { timeout: 30000 });
  await settle();

  // W12: a duplicate lands next to its original, not in the first free gap from the front-left corner. On a copy of
  // the build with only the trees and the star toppers, near the back right, so the scan order and "nearest" differ.
  await q(`(() => { const b = ${B}.scene.getState().build; ${B}.select(Object.values(b.instances).filter((i) => !['Christmas tree', 'Star topper'].includes(b.parts[i.partId].name)).map((i) => i.id)); })()`);
  await q(`${B}.run('instances.delete')`); await page.waitForTimeout(300);
  await q(`(() => { const t = ${copiesOf('Christmas tree')}[0]; const m = Array.from(t.transform); m[12] = 120; m[13] = 120; return ${B}.run('instances.move', { transforms: { [t.id]: m } }); })()`);
  await page.waitForTimeout(300);
  await q(`${B}.select([${copiesOf('Christmas tree')}[0].id])`);
  await q(`${B}.run('instances.duplicate')`);
  await page.waitForFunction(`${copiesOf('Christmas tree')}.length === 2`, null, { timeout: 30000 });
  r.duplicateGap = await q<number>(`(() => { const [a, b] = ${copiesOf('Christmas tree')}; return Math.hypot(a.transform[12] - b.transform[12], a.transform[13] - b.transform[13]); })()`);
  // the tree is ~68 mm across, 5 mm apart: the duplicate's centre is about one width away
  r.duplicateNearby = (r.duplicateGap as number) < 90;
  for (let k = 0; k < 4 && (await q<number>(`Object.keys(${B}.scene.getState().build.instances).length`)) !== 24; k++) { await q(`${B}.undo()`); await page.waitForTimeout(400); }
  await page.waitForFunction(`Object.keys(${B}.scene.getState().build.instances).length === 24`, null, { timeout: 30000 });
  await settle();

  // W9: put one ornament hook on another: the copies get an overlap error, the part row stays unmarked (its shape is fine)
  await q(`(() => { const [a, b] = ${copiesOf('Ornament hook')}; ${B}.run('instances.move', { transforms: { [b.id]: Array.from(a.transform) } }); })()`);
  await settle();
  const hookRow = page.locator('.parts-col-list li.part').filter({ hasText: 'Ornament hook' });
  r.overlapIssue = await q<boolean>(`${B}.issues.getState().issues.some((i) => i.kind === 'collision')`);
  r.partRowQuiet = (await hookRow.locator('.sev [data-severity], .sev button, .sev svg').count()) === 0;
  await hookRow.locator('[data-row-toggle]').click(); await page.waitForTimeout(300);
  r.copyRowMarked = await q<number>(`document.querySelectorAll('.parts-col-list li.copy .sev *').length`) > 0;
  // a shape problem still marks its part
  r.shapeMarksPart = (await page.locator('.parts-col-list li.part').filter({ hasText: 'Cracked bauble' }).locator('.sev *').count()) > 0;

  // W10: showing an issue leaves room around the part (the overlays stay clear)
  await page.locator('.parts-col-list li.part').filter({ hasText: 'Cracked bauble' }).locator('.sev button').first().click();
  await page.waitForTimeout(800);
  r.issueFill = await q<number>(`(() => {
    const vp = ${B}.viewport(), box = ${B}.interaction().selectionBox();
    let x0 = 1, x1 = -1, y0 = 1, y1 = -1;
    for (let k = 0; k < 8; k++) {
      const p = box.min.clone(); if (k & 1) p.x = box.max.x; if (k & 2) p.y = box.max.y; if (k & 4) p.z = box.max.z;
      p.project(vp.camera); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    return Math.max((x1 - x0) / 2, (y1 - y0) / 2); })()`);
  r.issueHasRoom = (r.issueFill as number) > 0 && (r.issueFill as number) < 0.75;
  console.log(JSON.stringify(r, null, 1));
  const failed = Object.entries(r).filter(([, v]) => v === false).map(([k]) => k);
  if (failed.length) throw new Error(`workflow failed: ${failed.join(', ')}`);
}
