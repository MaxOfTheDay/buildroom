/**
 * Fix buttons (docs/design-system.md "Fix buttons"): a fix says what it touches before it is pressed. Adds the sample
 * build plus Cracked bauble and Inside-out star, gives the bauble 3 copies, then checks in Inspect: the next step names
 * its target ("Repair 2 parts"), pointing at it lights exactly the copies Repair changes and its card lists each part,
 * the Issues panel doesn't offer the same Repair again, the toast names what was repaired in the past tense, history
 * names the parts, and one picked copy's card says Repair reaches all 3 copies. Run without --drop. SMOKE_SHOT_DIR saves
 * screenshots.
 */
import type { Page } from 'playwright-core';
import { openIssues } from './open-issues';

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const B = 'window.__buildroom';
  const dir = process.env.SMOKE_SHOT_DIR;
  const shot = async (n: string) => { if (dir) await page.screenshot({ path: `${dir}/${n}.png` }); };
  await page.getByRole('button', { name: /sample build/i }).first().click();
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(1000);
  await page.locator('.parts-col header').getByRole('button', { name: 'Add' }).click();
  await page.getByRole('menuitem', { name: /browse sample/i }).click();
  await page.locator('.sample-card', { hasText: 'Cracked bauble' }).click();
  await page.locator('.sample-card', { hasText: 'Inside-out star' }).click();
  await page.getByRole('button', { name: /^Add 2 parts$/ }).click();
  await page.waitForFunction(() => (window as any).__buildroom.issues.getState().issues.filter((i: any) => i.fixCommandId === 'parts.repair' && i.severity === 'error').length >= 2, null, { timeout: 40000 });
  await q(`(async () => { const s = ${B}.scene.getState(); const p = Object.values(s.build.parts).find((p) => p.name === 'Cracked bauble'); await ${B}.run('parts.setQuantity', { partId: p.id, quantity: 3 }); })()`);
  await q(`${B}.setStage('inspect')`);
  await q(`${B}.select([])`);
  await page.waitForTimeout(1500);

  // the copies Repair will change: every copy of a part with an error Repair fixes
  const expected = await q<string[]>(`(() => { const s = ${B}.scene.getState(); const parts = new Set(${B}.issues.getState().issues.filter((i) => i.fixCommandId === 'parts.repair' && i.severity === 'error').map((i) => i.partId));
    return Object.values(s.build.instances).filter((i) => parts.has(i.partId)).map((i) => i.id).sort(); })()`);
  const next = page.locator('[data-next-step][data-fix="parts.repair"]');
  out.nextLabel = (await next.innerText()).trim();
  out.labelNamesTarget = /^Repair (\d+ parts|Cracked bauble|Inside-out star)$/.test(out.nextLabel as string);
  await next.hover();
  await page.waitForTimeout(700);
  const lit = await q<string[]>(`[...(${B}.hover.getState().targets ?? [])].sort()`);
  out.hoverLightsTargets = lit.length === expected.length && lit.every((id, k) => id === expected[k]);
  out.hoverLightsRows = await q<number>(`document.querySelectorAll('.parts-col-list li[data-hovered]').length`) >= 2;
  out.cardListsParts = await q<string>(`document.querySelector('[data-slot=fix-card]')?.textContent ?? ''`);
  out.cardNamesBoth = /Cracked bauble ×3/.test(out.cardListsParts as string) && /Inside-out star/.test(out.cardListsParts as string);
  await shot('hover-next-step');
  await page.mouse.move(5, 5);
  await page.waitForTimeout(300);
  out.leaveClears = await q<boolean>(`!(${B}.hover.getState().targets?.length)`);

  // one Repair per screen: the open Issues panel doesn't repeat the stage header's
  await openIssues(page);
  await page.waitForTimeout(400);
  out.panelHasNoSecondRepair = await q<boolean>(`![...document.querySelectorAll('.tray-head button')].some((b) => /Repair/.test(b.textContent))`);
  out.noEllipsis = await q<boolean>(`![...document.querySelectorAll('button')].some((b) => /Repair.*…/.test(b.textContent))`);

  // the result names what was done
  await next.click();
  await page.waitForFunction(() => { const p = (window as any).__buildroom.scene.getState().preview; return p && !p.loading; }, null, { timeout: 30000 });
  await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).click();
  await page.waitForFunction(() => /Repaired/.test(document.querySelector('.vp-toast-region')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => {});
  out.toast = await q<string>(`document.querySelector('.vp-toast-region')?.textContent ?? ''`);
  await shot('toast');
  out.toastPastTenseWithNames = (out.toast as string).trim().startsWith('Repaired Cracked bauble (3 copies) and Inside-out star');
  out.history = await q<string>(`${B}.scene.getState().historyLabels.at(-1)?.label`);
  out.historyNames = /^Repair .*Cracked bauble/.test(out.history as string);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(1500);

  // one picked copy: Repair says it reaches all 3
  await q(`(() => { const s = ${B}.scene.getState(); const ids = Object.values(s.build.instances).filter((i) => s.build.parts[i.partId].name === 'Cracked bauble').map((i) => i.id); ${B}.select([ids[1]]); })()`);
  await page.waitForTimeout(800);
  out.copyReach = await q<string>(`document.querySelector('.part-attention')?.textContent ?? ''`);
  await shot('one-copy');
  out.copySaysAllCopies = /all 3 copies/.test(out.copyReach as string);
  return out;
}
