/**
 * A fix's preview lists what it changes, part by part (docs/design-system.md "Fix buttons", rule 4). Adds Cracked
 * bauble and Inside-out star to the sample build, presses the next step "Repair 2 parts" and checks: the preview bar
 * lists both parts with their own change, pointing at a row lights exactly that part's copies, unticking one previews
 * and applies the other only (the unticked part keeps its mesh), unticking both disables Apply, the bar stays
 * inside the window, and the copies the preview leaves alone are drawn faded until it ends. Run without --drop. SMOKE_SHOT_DIR saves screenshots.
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const B = 'window.__buildroom';
  const dir = process.env.SMOKE_SHOT_DIR;
  const shot = async (n: string) => { if (dir) await page.screenshot({ path: `${dir}/${n}.png` }); };
  const idle = () => page.waitForFunction(() => { const p = (window as any).__buildroom.scene.getState().preview; return p && !p.loading; }, null, { timeout: 30000 });
  const part = (n: string) => `Object.values(${B}.scene.getState().build.parts).find((p) => p.name === ${JSON.stringify(n)})`;

  await page.getByRole('button', { name: /sample build/i }).first().click();
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(1000);
  await page.locator('.parts-col header').getByRole('button', { name: 'Add' }).click();
  await page.getByRole('menuitem', { name: /browse sample/i }).click();
  await page.locator('.sample-card', { hasText: 'Cracked bauble' }).click();
  await page.locator('.sample-card', { hasText: 'Inside-out star' }).click();
  await page.getByRole('button', { name: /^Add 2 parts$/ }).click();
  await page.waitForFunction(() => (window as any).__buildroom.issues.getState().issues.filter((i: any) => i.fixCommandId === 'parts.repair' && i.severity === 'error').length >= 2, null, { timeout: 40000 });
  await q(`(async () => { await ${B}.run('parts.setQuantity', { partId: ${part('Cracked bauble')}.id, quantity: 2 }); })()`);
  await q(`${B}.setStage('inspect')`);
  await q(`${B}.select([])`);
  await page.waitForTimeout(1500);

  await page.locator('[data-next-step][data-fix="parts.repair"]').click();
  await idle();
  await page.waitForTimeout(500);
  const rows = page.locator('.preview-items li');
  out.rows = await rows.count();
  const texts = (await rows.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
  out.texts = texts;
  out.listsBoth = texts.length === 2 && texts.some((t) => t.startsWith('Cracked bauble')) && texts.some((t) => t.startsWith('Inside-out star'));
  out.eachSaysChange = texts.every((t) => /closes|turns|removes/.test(t));
  const box = await page.locator('.preview-bar').boundingBox();
  const vw = await q<number>('innerWidth');
  out.barInWindow = !!box && box.x >= 0 && box.x + box.width <= vw;
  await shot('preview-list');
  // the copies the repair leaves alone step back: every copy but the 3 it reshapes (2 baubles, 1 star)
  const total = await q<number>(`Object.keys(${B}.scene.getState().build.instances).length`);
  out.dimmed = await q<number>(`${B}.viewport().parts.dimmedCount()`);
  out.othersDimmed = out.dimmed === total - 3;
  // nothing half under the bar: an earlier toast steps aside while it is up
  out.noToastUnderBar = await q<boolean>(`[...document.querySelectorAll('.vp-toast')].every((t) => !t.offsetParent)`);

  // pointing at the bauble's row lights its 2 copies, nothing else
  const bauble = rows.filter({ hasText: 'Cracked bauble' });
  await bauble.hover();
  await page.waitForTimeout(400);
  const lit = await q<string[]>(`[...(${B}.hover.getState().targets ?? [])].sort()`);
  const baubleCopies = await q<string[]>(`Object.values(${B}.scene.getState().build.instances).filter((i) => i.partId === ${part('Cracked bauble')}.id).map((i) => i.id).sort()`);
  out.rowLightsCopies = lit.length === 2 && lit.every((id, k) => id === baubleCopies[k]);
  await shot('preview-row-hover');

  // untick the star: the preview runs again for the bauble only, the star row stays, unticked
  await rows.filter({ hasText: 'Inside-out star' }).locator('[data-row-main]').click();
  await idle();
  await page.waitForTimeout(500);
  out.afterUntick = await q<string>(`${B}.scene.getState().preview?.message ?? ''`);
  out.messageBaubleOnly = (out.afterUntick as string).startsWith('Repair Cracked bauble:');
  out.starStaysUnticked = (await rows.filter({ hasText: 'Inside-out star' }).innerText()).includes('left as it is');
  // untick the bauble too: Apply is off; tick it again
  await bauble.locator('[data-row-main]').click();
  await page.waitForTimeout(400);
  out.noneTickedApplyOff = await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).isDisabled();
  await shot('preview-none');
  await bauble.locator('[data-row-main]').click();
  await idle();
  await page.waitForTimeout(500);
  const starMesh = await q<string>(`${part('Inside-out star')}.meshId`);
  const baubleMesh = await q<string>(`${part('Cracked bauble')}.meshId`);
  await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).click();
  await page.waitForTimeout(2000);
  out.starUntouched = (await q<string>(`${part('Inside-out star')}.meshId`)) === starMesh;
  out.baubleRepaired = (await q<string>(`${part('Cracked bauble')}.meshId`)) !== baubleMesh;
  out.dimGoneAfterApply = (await q<number>(`${B}.viewport().parts.dimmedCount()`)) === 0;
  out.toast = await q<string>(`${B}.scene.getState().result?.text ?? ''`);
  return out;
}
