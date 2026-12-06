/**
 * Journey review W3: a design warning can be accepted. The fragile snowflake's thin walls: Accept on its row (card),
 * the warning leaves the counts and the rail, Export's Mesh quality says "1 accepted", Reopen brings it back, and
 * Undo takes the acceptance back. Runs on the sample build (no --drop).
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  const r: Record<string, unknown> = {};
  const B = 'window.__buildroom';
  const settle = () => page.waitForFunction(`(() => { const s = ${B}.issues.getState(); return s.pending === 0 && s.measuring === 0 && !s.checkingPlacement; })()`, null, { timeout: 120000 }).then(() => page.waitForTimeout(400));
  const warnings = () => q<number>(`${B}.issues.getState().counts.warning`);
  await page.getByRole('button', { name: /^Try the sample build/ }).click();
  await page.waitForFunction(`Object.keys(${B}.scene.getState().build.instances).length > 0`, null, { timeout: 30000 });
  await settle();
  const before = await warnings();
  await q(`(() => { const b = ${B}.scene.getState().build; ${B}.select(Object.values(b.instances).filter((i) => b.parts[i.partId].name === 'Fragile snowflake').slice(0, 1).map((i) => i.id)); })()`);
  await page.waitForTimeout(400);
  const card = page.locator('.part-card');
  await card.getByRole('button', { name: 'Accept' }).click();
  await settle();
  r.warningGone = (await warnings()) === before - 1;
  r.listedAccepted = (await card.locator('.issue-row-title', { hasText: 'Thin walls, accepted' }).count()) === 1;
  r.reopenOffered = (await card.getByRole('button', { name: 'Reopen' }).count()) === 1;
  if (process.env.SMOKE_SHOT_DIR) await page.locator('.parts-col').screenshot({ path: `${process.env.SMOKE_SHOT_DIR}/accepted-card.png` });
  r.listMarkGone = (await page.locator('.parts-col-list li.part').filter({ hasText: 'Fragile snowflake' }).locator('.sev *').count()) === 0;
  await q(`${B}.setStage('export')`); await page.waitForTimeout(500);
  r.exportSays = await q<string>(`[...document.querySelectorAll('aside.panel section[aria-label=Checks] .issue-row')].map((x) => x.textContent).find((t) => /Mesh quality/.test(t)) ?? ''`);
  r.exportCountsAccepted = /1 accepted/.test(r.exportSays as string);
  await q(`${B}.undo()`); await settle();
  r.undoReopens = (await warnings()) === before;
  console.log(JSON.stringify(r, null, 1));
  const failed = Object.entries(r).filter(([, v]) => v === false).map(([k]) => k);
  if (failed.length) throw new Error(`accept failed: ${failed.join(', ')}`);
}
