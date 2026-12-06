/**
 * History list (src/app/HistoryMenu.tsx, docs/design-system.md "History list"): on the sample build, after a few steps
 * and two undos, the list marks the current row "Now", dims the undone rows (no strike-through) under "Undone", ends
 * with "Empty build", names the sample import "Add sample build (7 parts)", gives every row an icon and a time; pointing
 * at a row lights the copies that step changed; choosing a row keeps the list open; ↑/↓ step the build; Esc closes and
 * a jump of more than one step announces itself with the way back; Mod+Alt+Z and the palette open the list.
 * Run without --drop. SMOKE_SHOT_DIR saves screenshots.
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const B = 'window.__buildroom';
  const dir = process.env.SMOKE_SHOT_DIR;
  const shot = async (n: string, clip = false) => {
    if (!dir) return;
    const b = clip ? await page.locator('.history-menu').boundingBox() : null;
    await page.screenshot({ path: `${dir}/${n}.png`, clip: b ? { x: Math.max(0, b.x - 320), y: 0, width: b.width + 340, height: b.y + b.height + 12 } : undefined });
  };
  const index = () => q<number>(`${B}.scene.getState().historyLabels.filter((h) => !h.undone).length`);
  await page.getByRole('button', { name: /sample build/i }).first().click();
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(1000);
  const ids = (name: string) => `Object.values(${B}.scene.getState().build.instances).filter((i) => ${B}.scene.getState().build.parts[i.partId].name === '${name}').map((i) => i.id)`;
  await q(`${B}.run('build.rename', { name: 'Workshop order 12' })`);
  await q(`(async () => { const s = ${B}.scene.getState(); const p = Object.values(s.build.parts).find((p) => p.name === 'Star topper'); await ${B}.run('parts.setQuantity', { partId: p.id, quantity: 3 }); await ${B}.run('parts.setQuantity', { partId: p.id, quantity: 4 }); })()`);
  await q(`${B}.select(${ids('Candy cane')})`);
  await q(`${B}.run('instances.turn', { ids: ${ids('Candy cane')}, axis: 'z', degrees: 90 })`);
  await q(`${B}.select(${ids('Ornament hook')})`);
  await q(`${B}.run('instances.duplicate')`);
  await q(`${B}.run('build.rename', { name: 'Workshop order 13' })`);
  await q(`${B}.undo()`); await q(`${B}.undo()`);
  await q(`${B}.select([])`);
  await page.waitForTimeout(800);
  out.steps = await q(`${B}.scene.getState().historyLabels.map((h) => h.label)`);
  out.quantityMerged = (out.steps as string[]).filter((l) => l.startsWith('Star topper')).length === 1;

  await page.getByRole('button', { name: 'History' }).click();
  await page.waitForTimeout(500);
  const menu = page.locator('.history-menu');
  out.text = await menu.innerText();
  out.nowRow = (await menu.locator('[data-now]').innerText()).replace(/\s+/g, ' ');
  out.nowIsCurrent = /Turn Candy cane .* Now/.test(out.nowRow as string);
  out.undoneDimmed = await menu.locator('[data-undone]').count() === 2
    && await menu.locator('[data-undone]').first().evaluate((el) => getComputedStyle(el).textDecorationLine === 'none');
  out.dividers = (out.text as string).includes('Undone: Redo brings these back') && (out.text as string).includes('Done');
  out.base = (out.text as string).trim().split('\n').slice(-2).join(' ').includes('Empty build');
  out.sampleLabel = (out.text as string).includes('Add sample build (7 parts)');
  out.iconsAndTimes = await menu.locator('.history-row').evaluateAll((rows) => rows.every((r) => r.querySelector('svg') && r.querySelector('.history-time')));
  await shot('history-open', true);

  // pointing at the Turn row lights the candy canes it turned
  const canes = await q<string[]>(`${ids('Candy cane')}.slice().sort()`);
  await menu.locator('.history-row', { hasText: 'Turn Candy cane' }).hover({ timeout: 3000 }).catch((e) => { out.hoverError = String(e).slice(0, 200); });
  await page.waitForTimeout(400);
  const lit = await q<string[]>(`[...(${B}.hover.getState().targets ?? [])].sort()`);
  out.hoverLights = lit.length > 0 && lit.every((id) => canes.includes(id));
  await shot('history-hover');

  // choosing a row goes there and the list stays open
  const from = await index();
  await menu.locator('.history-row', { hasText: 'Rename to Workshop order 12' }).click();
  await page.waitForTimeout(500);
  out.jumped = await index() === 1 + 1; // sample import + rename
  out.staysOpen = await menu.isVisible();
  // ↓ steps the build back one step
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(400);
  out.arrowSteps = await index() === 1;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  out.closed = !(await menu.isVisible());
  out.toast = await q<string>(`document.querySelector('.vp-toast-region')?.innerText ?? ''`);
  out.jumpNote = /Back to “Add sample build \(7 parts\)”, 3 steps undone/.test(out.toast as string) && /Redo 3 steps/.test(out.toast as string);
  await shot('history-jump');
  await page.locator('.vp-toast-region').getByRole('button', { name: 'Redo 3 steps' }).click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(400);
  out.wayBack = await index() === from;
  out.leftLit = await q(`(${B}.hover.getState().targets ?? []).length === 0`);

  // Mod+Alt+Z opens it, and the palette has it
  await page.locator('.viewport canvas').first().click({ position: { x: 20, y: 20 } }).catch(() => {});
  await page.keyboard.press('Control+Alt+z');
  await page.waitForTimeout(400);
  out.keyOpens = await menu.isVisible();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('history');
  await page.waitForTimeout(400);
  out.inPalette = await page.locator('[cmdk-item]', { hasText: 'History' }).count() > 0;
  await page.keyboard.press('Escape');

  const ok = out.quantityMerged && out.nowIsCurrent && out.undoneDimmed && out.dividers && out.base && out.sampleLabel && out.iconsAndTimes
    && out.hoverLights && out.jumped && out.staysOpen && out.arrowSteps && out.closed && out.jumpNote && out.wayBack && out.leftLit && out.keyOpens && out.inPalette;
  return { ok, ...out };
}
