/**
 * Lock badges follow the build: lock → unlock → undo → redo, each step leaves exactly one badge per locked copy.
 * SMOKE_HASH='?debug&noautosave' SMOKE_STEPS=$PWD/scripts/smoke/lock-badge.ts npx tsx scripts/smoke.ts /tmp/l.png --drop test/fixtures/Knob.stl
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const state = async () => {
    await page.waitForTimeout(250);
    const locked = await q<number>(`Object.values(window.__buildroom.scene.getState().build.instances).filter((i) => i.locked).length`);
    const badges = await page.locator('.vp-lock').count();
    return { locked, badges };
  };
  const ids = await q<string[]>(`Object.keys(window.__buildroom.scene.getState().build.instances)`);
  const lock = (locked: boolean) => q(`window.__buildroom.run('instances.setLocked', { ids: ${JSON.stringify(ids)}, locked: ${locked} })`);
  const steps: Record<string, { locked: number; badges: number }> = {};
  await lock(true); steps.lock = await state();
  await lock(false); steps.unlock = await state();
  await page.locator('canvas').first().focus();
  await page.keyboard.press('Control+z'); steps.undo = await state();
  await page.keyboard.press('Control+Shift+z'); steps.redo = await state();
  await lock(true); await lock(false); steps.relockUnlock = await state();
  const bad = Object.entries(steps).filter(([, s]) => s.locked !== s.badges).map(([k]) => k);
  if (bad.length) throw new Error(`badges out of step after ${bad.join(', ')}: ${JSON.stringify(steps)}`);
  return steps;
}
