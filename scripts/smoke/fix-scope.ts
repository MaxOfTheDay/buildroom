/**
 * Placement fixes move only what they name (docs/design-system.md "Fix buttons", rule 3). On the sample build: an
 * ornament hook moved into the tree, a star topper sunk below the plate, a candy cane pushed beside the volume. Checks
 * the Overlap group's fix is "Nest 2 copies apart", lights just those 2, and its applied nest leaves every other copy
 * where it was; the Outside group gets one fix for its mixed causes; a row's Drop to plate keeps the selection and
 * says what it did; the Place panel says "Nest all N"; a nest of some copies doesn't claim "Everything fits".
 * Run without --drop. SMOKE_SHOT_DIR saves screenshots.
 */
import type { Page } from 'playwright-core';
import { openIssues } from './open-issues';

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const B = 'window.__buildroom';
  const dir = process.env.SMOKE_SHOT_DIR;
  const shot = async (n: string) => { if (dir) await page.screenshot({ path: `${dir}/${n}.png` }); };
  const idsOf = (n: string) => `Object.values(${B}.scene.getState().build.instances).filter((i) => ${B}.scene.getState().build.parts[i.partId].name === ${JSON.stringify(n)}).map((i) => i.id)`;
  const where = () => q<Record<string, string>>(`Object.fromEntries(Object.values(${B}.scene.getState().build.instances).map((i) => [i.id, [12, 13, 14].map((k) => i.transform[k].toFixed(2)).join(',')]))`);
  const idle = () => page.waitForFunction(() => { const p = (window as any).__buildroom.scene.getState().preview; return p && !p.loading; }, null, { timeout: 30000 });

  await page.getByRole('button', { name: /sample build/i }).first().click();
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await q(`${B}.setStage('place')`);
  // trouble: hook into the tree, star topper 15 mm below the plate, candy cane 400 mm beside the volume
  await q(`(async () => { const b = ${B}.scene.getState().build; const tree = b.instances[${idsOf('Christmas tree')}[0]].transform; const T = {};
    const at = (id, f) => { const m = Array.from(b.instances[id].transform); f(m); T[id] = m; };
    at(${idsOf('Ornament hook')}[0], (m) => { m[12] = tree[12]; m[13] = tree[13]; m[14] = tree[14] + 30; });
    at(${idsOf('Star topper')}[0], (m) => { m[14] -= 15; });
    at(${idsOf('Candy cane')}[0], (m) => { m[12] += 400; });
    ${B}.select(Object.keys(T)); await ${B}.run('instances.move', { transforms: T }); ${B}.select([]); })()`);
  await page.waitForFunction(() => { const xs = (window as any).__buildroom.issues.getState().issues; return xs.some((i: any) => i.kind === 'collision') && xs.filter((i: any) => i.kind === 'out-of-volume').length >= 2; }, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  await openIssues(page);
  await page.waitForTimeout(400);

  // Overlap: the group's fix names and lights its 2 copies
  const overlapIds = await q<string[]>(`(() => { const i = ${B}.issues.getState().issues.find((x) => x.kind === 'collision'); return [i.instanceId, ...(i.others ?? [])].sort(); })()`);
  const overlapFix = page.locator('[data-slot=issue-group]', { hasText: 'Overlap' }).locator('[data-fix]').first()
    .or(page.locator('.tray-list li', { hasText: 'Overlap' }).locator('[data-fix]').first());
  out.overlapLabel = (await overlapFix.first().innerText()).trim();
  out.overlapNamesTwo = /^Nest (2 copies apart|apart)$/.test(out.overlapLabel as string);
  await overlapFix.first().hover();
  await page.waitForTimeout(600);
  const lit = await q<string[]>(`[...(${B}.hover.getState().targets ?? [])].sort()`);
  out.overlapLightsTwo = lit.length === 2 && lit.every((id, k) => id === overlapIds[k]);
  await shot('overlap-hover');
  // apply: only those 2 move
  const before = await where();
  await overlapFix.first().click();
  await idle();
  await page.waitForTimeout(1500);
  out.partialMessage = await q<string>(`${B}.scene.getState().preview?.message ?? ''`);
  out.partialNoEverythingFits = !/Everything fits|density/.test(out.partialMessage as string);
  // the nest of 2 copies of 2 parts lists each part and how many of its copies move (rule 4)
  out.nestRows = (await page.locator('.preview-items li').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  out.nestListsParts = (out.nestRows as string[]).length === 2 && (out.nestRows as string[]).every((t) => /moves 1 copy/.test(t));
  await shot('overlap-preview');
  await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).click();
  await page.waitForTimeout(2000);
  const after = await where();
  const moved = Object.keys(before).filter((id) => before[id] !== after[id]).sort();
  out.movedOnlyTwo = moved.length > 0 && moved.every((id) => overlapIds.includes(id));
  out.nestToast = await q<string>(`document.querySelector('.vp-toast-region')?.textContent ?? ''`);
  out.nestToastPast = (out.nestToast as string).trim().startsWith('Nested ');

  // Outside: one fix for the mixed group (star below, cane beside)
  await page.waitForTimeout(800);
  out.outsideGroupFix = await q<string>(`[...document.querySelectorAll('.tray-list li')].find((l) => l.textContent.startsWith('Outside build volume'))?.querySelector('[data-fix]')?.textContent ?? ''`);
  out.outsideHasOneFix = /^Nest 2 copies inside$/.test(out.outsideGroupFix as string);

  // a row's Drop to plate (the cane back inside, so the star's row stands alone): keeps the selection, says what it did
  await q(`(async () => { const b = ${B}.scene.getState().build; const id = ${idsOf('Candy cane')}[0]; const m = Array.from(b.instances[id].transform); m[12] -= 400;
    ${B}.select([id]); await ${B}.run('instances.move', { transforms: { [id]: m } }); })()`);
  await page.waitForFunction(() => (window as any).__buildroom.issues.getState().issues.filter((i: any) => i.kind === 'out-of-volume').length === 1, null, { timeout: 30000 });
  const hooks = await q<string[]>(`${idsOf('Ornament hook')}.slice(3, 5)`);
  await q(`${B}.select(${JSON.stringify(hooks)})`);
  await page.waitForTimeout(600);
  const drop = page.locator('.tray-list [data-fix="instances.dropCopies"]').first();
  out.dropRowLabel = await drop.innerText().catch(() => '');
  if (await drop.count()) {
    await drop.click();
    await page.waitForTimeout(2000);
    out.dropKeepsSelection = await q<boolean>(`(() => { const s = ${B}.scene.getState().selection; return s.length === 2 && ${JSON.stringify(hooks)}.every((id) => s.includes(id)); })()`);
    out.dropToast = await q<string>(`document.querySelector('.vp-toast-region')?.textContent ?? ''`);
    out.dropSaysIt = /^Dropped (copy \d of )?Star topper to the plate/.test((out.dropToast as string).trim());
  } else out.dropKeepsSelection = false;

  // the Place panel says its reach
  await q(`${B}.select([])`);
  await page.waitForTimeout(400);
  out.panelButtons = await q<string[]>(`[...document.querySelectorAll('[aria-label=Placement] button, section button')].map((b) => b.textContent.trim()).filter((t) => /Nest|Arrange/.test(t))`);
  out.panelNestAll = (out.panelButtons as string[]).some((t) => /^Nest all \d+$/.test(t));
  await shot('panel');
  return out;
}
