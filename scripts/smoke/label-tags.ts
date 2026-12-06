/**
 * Label numbering: with several copies selected, Label numbers them as the plate reads (front row first, left to
 * right) and tags each copy with its text while the tool is open; Emboss raises it; the part card names it and removes it. Run without --drop (it adds the sample build).
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const q = <T>(f: string) => page.evaluate(f) as Promise<T>;
  await page.getByRole('button', { name: /sample build/i }).first().click();
  await page.waitForFunction(() => Object.keys((window as unknown as { __buildroom: { scene: { getState(): { build: { instances: object } } } } }).__buildroom.scene.getState().build.instances).length > 4, null, { timeout: 60000 });
  // the part with the most copies, all of them selected in a shuffled order
  await q(`(() => { const b = window.__buildroom, s = b.scene.getState(); b.setStage('place');
    const by = {}; for (const i of Object.values(s.build.instances)) (by[i.partId] ??= []).push(i.id);
    const ids = Object.values(by).sort((a, c) => c.length - a.length)[0]; b.select(ids.slice().reverse()); })()`);
  await page.waitForTimeout(300);
  await page.locator('.viewport canvas').focus();
  await page.keyboard.press('7'); // top view: every tag in sight
  await page.keyboard.press('t');
  await page.waitForFunction(() => /Engraves /.test(document.querySelector('.tool-panel-status')?.textContent ?? ''), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  const tags = await q<{ t: string; x: number; y: number }[]>(`[...document.querySelectorAll('.vp-label-tag')].map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, x: r.x, y: r.y }; })`);
  await page.screenshot({ path: process.env.LABEL_SHOT ?? '/tmp/label-tags.png' });
  const n = await q<number>(`window.__buildroom.scene.getState().selection.length`);
  if (tags.length !== n) throw new Error(`${tags.length} tags for ${n} copies`);
  // top view, front (−Y) at the bottom of the screen: the lowest row on screen holds 01, left to right
  const bottom = Math.max(...tags.map((t) => t.y));
  const row = tags.filter((t) => bottom - t.y < 12).sort((a, b) => a.x - b.x).map((t) => t.t);
  if (row[0] !== '01' || row.some((t, k) => k && t! <= row[k - 1]!)) throw new Error(`front row reads ${row.join(' ')}`);
  // Emboss: the preview says it raises the text, and the depth field becomes Raised by
  await page.locator('.tool-panel').getByRole('radio', { name: 'Emboss' }).click();
  await page.waitForFunction(() => (document.querySelector('.tool-panel-status')?.textContent ?? '').startsWith('Raises '), null, { timeout: 30000 });
  if (!(await page.locator('.tool-panel').getByText('Raised by').count())) throw new Error('no Raised by field');
  await page.screenshot({ path: process.env.LABEL_SHOT2 ?? '/tmp/label-emboss.png' });
  // applied: the part card names the label (first … last), and × removes it
  await page.locator('.tool-panel').getByRole('button', { name: 'Apply' }).click();
  await page.waitForFunction(() => /Label \(raised\)/.test(document.querySelector('.part-card')?.textContent ?? ''), null, { timeout: 15000 });
  const card = await q<string>(`document.querySelector('.part-card').textContent`);
  if (!/01 … 12/.test(card)) throw new Error(`card label reads: ${card}`);
  await page.screenshot({ path: process.env.LABEL_SHOT3 ?? '/tmp/label-card.png' });
  await page.locator('.part-card').getByRole('button', { name: 'Remove label' }).click();
  await page.waitForFunction(() => !Object.values((window as unknown as { __buildroom: { scene: { getState(): { build: { instances: Record<string, { label?: object }> } } } } }).__buildroom.scene.getState().build.instances).some((i) => i.label), null, { timeout: 15000 });
  return { copies: n, frontRow: row, emboss: true, card: 'ok' };
}
