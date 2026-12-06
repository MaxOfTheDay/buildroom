/**
 * Steady-screen check (docs/design-system.md, "Calm" rule 6): replays everyday actions on the sample build
 * and reports, per action, Chrome's layout-shift score with the elements that moved, and the longest
 * input-to-paint time. Target: no shift outside the area acted on, every input under 100 ms (headless uses a
 * software GPU, so times are pessimistic; compare before/after on the same machine).
 * Usage: npx vite build && SMOKE_STEPS=$PWD/scripts/smoke/steady.ts npx tsx scripts/smoke.ts /tmp/steady.png
 */
import type { Page } from 'playwright-core';

type Row = { shift: number; moved: string; inputMs: number };

export default async function (page: Page) {
  // a string, not a function: tsx would wrap named helpers in __name(), which the page doesn't have
  await page.evaluate(`(() => {
    window.__shifts = []; window.__inputs = [];
    const name = (n) => { if (!n || n.nodeType !== 1) return '?'; return (n.getAttribute('aria-label') || n.className.toString().split(' ')[0] || n.tagName) + ': ' + (n.textContent || '').slice(0, 28); };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__shifts.push({ t: e.startTime, v: e.value, s: (e.sources || []).map((x) => name(x.node)) }); }).observe({ type: 'layout-shift' });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (/click|keydown|pointerdown|pointerup/.test(e.name)) window.__inputs.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'event', durationThreshold: 16 });
  })()`);
  const rows: Record<string, Row> = {};
  async function step(label: string, act: () => Promise<unknown>, wait = 1500) {
    const t0 = await page.evaluate(() => performance.now());
    await act();
    await page.waitForTimeout(wait);
    rows[label] = await page.evaluate((t0) => {
      const w = window as unknown as { __shifts: { t: number; v: number; s: string[] }[]; __inputs: { t: number; d: number }[] };
      const sh = w.__shifts.filter((e) => e.t >= t0), inp = w.__inputs.filter((e) => e.t >= t0);
      return { shift: +sh.reduce((a, e) => a + e.v, 0).toFixed(4), moved: [...new Set(sh.flatMap((e) => e.s))].slice(0, 5).join(' | '), inputMs: Math.round(Math.max(0, ...inp.map((e) => e.d))) };
    }, t0);
  }
  const part = (name: string) => page.getByText(name, { exact: true }).first();
  await step('add the sample build', () => page.getByRole('button', { name: /^Try the sample build/ }).first().click(), 8000);
  await step('select a part', () => part('Cracked bauble').click());
  await step('select another part', () => part('Bell in inches').click());
  await step('clear selection (Esc)', () => page.keyboard.press('Escape'));
  await step('go to Place (Alt+2)', () => page.keyboard.press('Alt+2'), 3000);
  await step('select a part in Place', () => part('Fragile snowflake').click());
  await step('go to Validate (Alt+3)', () => page.keyboard.press('Alt+3'), 3000);
  await step('go to Export (Alt+4)', () => page.keyboard.press('Alt+4'));
  await step('back to Inspect (Alt+1)', () => page.keyboard.press('Alt+1'));
  await step('hover a part row', () => part('Bell in inches').hover(), 800);
  await step('open or close the tray', () => page.getByRole('region', { name: 'Issues' }).locator('h2').click(), 1000);
  const total = +Object.values(rows).reduce((a, r) => a + r.shift, 0).toFixed(4);
  const slowest = Math.max(...Object.values(rows).map((r) => r.inputMs));
  return { rows, total, slowest };
}
