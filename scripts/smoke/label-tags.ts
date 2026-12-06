/**
 * Label numbering: with several copies selected, Label numbers them as the plate reads (front row first, left to
 * right) and tags each copy with its text while the tool is open; Emboss raises it; the part card names it; a second
 * label is added beside the first; × removes each. Run without --drop (it adds the sample build).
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
  // a second label: the card's label opens the tool on it, + Add label starts a new one at its own spot
  const labelsOf = () => q<{ texts: string[]; points: number[][] }[]>(`window.__buildroom.scene.getState().selection.map((id) => { const l = window.__buildroom.scene.getState().build.instances[id].labels ?? []; return { texts: l.map((x) => x.text), points: l.map((x) => x.placement.point) }; })`);
  await page.locator('.part-card').getByRole('button', { name: /^Edit label/ }).click();
  await page.locator('.tool-panel').getByRole('button', { name: '+ Add label' }).click();
  await page.waitForFunction(() => (document.querySelector('#label-text') as HTMLInputElement | null)?.value === '{part}', null, { timeout: 15000 });
  await page.waitForFunction(() => /Engraves /.test(document.querySelector('.tool-panel-status')?.textContent ?? ''), null, { timeout: 30000 });
  // a short mark fits beside the number on these small hooks: pick the suggested spot again for it
  await page.locator('#label-text').fill('H');
  const where = page.locator('.tool-panel').getByRole('combobox').filter({ hasText: /spot|side/ });
  await where.click(); await page.getByRole('option', { name: 'Front side' }).click();
  await where.click(); await page.getByRole('option', { name: 'Suggested spot' }).click();
  await page.waitForFunction(() => /Engraves H /.test(document.querySelector('.tool-panel-status')?.textContent ?? ''), null, { timeout: 30000 });
  await page.screenshot({ path: process.env.LABEL_SHOT4 ?? '/tmp/label-second.png' });
  await page.locator('.tool-panel').getByRole('button', { name: 'Apply' }).click();
  await page.waitForFunction(() => /Label 2/.test(document.querySelector('.part-card')?.textContent ?? ''), null, { timeout: 15000 });
  await page.waitForTimeout(400);
  if (await q<string | undefined>(`window.__buildroom.scene.getState().preview?.commandId`)) throw new Error('a label preview is open after Apply');
  const two = await labelsOf();
  if (!two.every((l) => l.texts.length === 2)) throw new Error(`labels after adding: ${JSON.stringify(two.map((l) => l.texts))}`);
  const gap = Math.hypot(...two[0].points[0].map((x, k) => x - two[0].points[1][k]));
  if (gap < 5) throw new Error(`second label sits on the first (${gap.toFixed(1)} mm apart)`);
  const rows = await q<number>(`[...document.querySelectorAll('.ui-field-label')].filter((f) => /^Label \\d/.test(f.textContent)).length`);
  if (rows !== 2) throw new Error(`${rows} label rows on the card`);
  await page.screenshot({ path: process.env.LABEL_SHOT5 ?? '/tmp/label-two.png' });
  // × on the first removes only it
  await page.locator('.part-card').getByRole('button', { name: /^Remove label 01/ }).click();
  await page.waitForFunction(() => !/Label 2/.test(document.querySelector('.part-card')?.textContent ?? ''), null, { timeout: 15000 });
  const one = await labelsOf();
  if (!one.every((l, k) => l.texts.length === 1 && l.texts[0] === two[k].texts[1])) throw new Error(`after removing the first: ${JSON.stringify(one.map((l) => l.texts))}`);
  await page.locator('.part-card').getByRole('button', { name: /^Remove label/ }).click();
  await page.waitForFunction(() => !Object.values((window as unknown as { __buildroom: { scene: { getState(): { build: { instances: Record<string, { labels?: object[] }> } } } } }).__buildroom.scene.getState().build.instances).some((i) => i.labels), null, { timeout: 15000 });
  return { copies: n, frontRow: row, emboss: true, card: 'ok', second: two[0].texts[1], apartMm: +gap.toFixed(1), cardRows: rows };
}
