/**
 * Performance pass (CLAUDE.md §9): a 200-copy build, then the everyday actions on it, recording
 * main-thread long tasks (> 50 ms) per action. Headless uses a software GPU, so render time is
 * pessimistic; the point is to find main-thread work that belongs in a worker or should be batched.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  await page.evaluate(() => {
    (window as any).__long = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) (window as any).__long.push({ t: Math.round(e.startTime), d: Math.round(e.duration) }); }).observe({ type: 'longtask', buffered: false });
  });
  const mark = () => page.evaluate(() => performance.now());
  const settle = () => page.waitForFunction(() => { const b = (window as any).__buildroom; return !b.issues.getState().checkingPlacement && b.scene.getState().jobs.length === 0; }, null, { timeout: 60000 });
  const results: Record<string, { ms: number; longest: number; long: number; total: number }> = {};
  async function measure(name: string, act: () => Promise<unknown>) {
    const t0 = await mark();
    await act();
    await page.waitForTimeout(400); await settle();
    const t1 = await mark();
    const tasks = (await page.evaluate(() => (window as any).__long)) as { t: number; d: number }[];
    const mine = tasks.filter((x) => x.t >= t0 && x.t <= t1);
    results[name] = { ms: Math.round(t1 - t0), longest: Math.max(0, ...mine.map((x) => x.d)), long: mine.length, total: mine.reduce((a, x) => a + x.d, 0) };
  }
  const br = (f: string) => page.evaluate(f);
  await br(`window.__buildroom.setStage('place')`);
  await measure('quantity to 25 each (200 copies)', () => br(`(async () => { const b = window.__buildroom; for (const p of Object.values(b.scene.getState().build.parts)) await b.run('parts.setQuantity', { partId: p.id, quantity: 25 }); })()`));
  await measure('select all (Ctrl+A)', async () => { await page.mouse.click(600, 760); await page.keyboard.press('Control+A'); });
  await measure('clear selection (Esc)', () => page.keyboard.press('Escape'));
  await measure('orbit drag', async () => { await page.mouse.move(500, 400); await page.mouse.down(); for (let i = 0; i < 20; i++) await page.mouse.move(500 + i * 10, 400 + i * 3); await page.mouse.up(); });
  await measure('auto-nest preview + apply', async () => {
    await page.getByRole('region', { name: 'Placement' }).getByRole('button', { name: /^Auto-nest build/ }).click();
    await page.waitForFunction(() => /fits|not fit/.test(document.querySelector('.preview-bar')?.textContent ?? ''), null, { timeout: 60000 });
    await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).click();
  });
  await measure('undo', () => page.keyboard.press('Control+Z'));
  await measure('redo', () => page.keyboard.press('Control+Shift+Z'));
  await measure('switch to Validate', () => br(`window.__buildroom.setStage('validate')`));
  await measure('open palette', async () => { await page.keyboard.press('Control+K'); await page.keyboard.type('arr'); await page.keyboard.press('Escape'); });
  await page.screenshot({ path: '/tmp/m5-perf.png' });
  return results;
}
