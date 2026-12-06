/**
 * First-run walk: start from the empty workspace the way a newcomer would, then follow the workflow to an
 * exported 3MF. Start with the sample build (default) or with dropped files (`--drop …`, SMOKE_PATH=import).
 * Fixes what the app offers (Repair, File units: inch), auto-nests in Place, waits for a green pre-flight
 * and downloads the 3MF. Screenshots go to /tmp/first-run-*.png.
 * Usage: SMOKE_HASH='?debug&noautosave' SMOKE_STEPS=$PWD/scripts/smoke/first-run.ts npx tsx scripts/smoke.ts /tmp/fr.png
 */
import type { Page } from 'playwright-core';
import { openIssues } from './open-issues';
import { readFile } from 'node:fs/promises';
import { read3mf } from '../../src/io/importers/3mf';

const START = ['Try the sample build', 'Add sample build', 'Load sample build'];

export default async function (page: Page) {
  const br = <T>(f: string) => page.evaluate(f) as Promise<T>;
  const shot = (n: string) => page.screenshot({ path: `/tmp/first-run-${n}.png` });
  const r: Record<string, unknown> = { path: process.env.SMOKE_PATH ?? 'sample' };
  const copies = () => br<number>(`Object.keys(window.__buildroom.scene.getState().build.instances).length`);
  const issues = () => br<{ kind: string; severity: string; fix?: string; part?: string }[]>(`window.__buildroom.issues.getState().issues.map((i) => ({ kind: i.kind, severity: i.severity, fix: i.fixCommandId, part: i.partId }))`);
  const steps: string[] = []; r.nextSteps = steps;
  const note = async (at: string) => steps.push(`${at}: ${(await page.locator('[data-next-step]').first().textContent({ timeout: 1000 }).catch(() => '')) || '(none)'}`);
  const settle = () => page.waitForFunction(() => { const s = (window as any).__buildroom.issues.getState(); return s.pending === 0 && s.measuring === 0 && !s.checkingPlacement; }, null, { timeout: 120000 }).then(() => page.waitForTimeout(400));
  const apply = async () => {
    await page.waitForFunction(() => { const t = document.querySelector('.preview-bar')?.textContent ?? ''; return t && !/Preparing/.test(t); }, null, { timeout: 60000 });
    await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).click();
    await page.waitForFunction(() => !document.querySelector('.preview-bar'), null, { timeout: 60000 });
  };

  // 1. start
  await shot('0-empty');
  const t0 = Date.now();
  if (r.path === 'sample') {
    let clicked = '';
    for (const name of START) { const b = page.getByRole('button', { name: new RegExp(`^${name}`) }); if (await b.count()) { await b.first().click(); clicked = name; break; } }
    r.start = clicked || false;
    await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 30000 });
  }
  r.firstPartsMs = Date.now() - t0;
  await settle();
  r.settledMs = Date.now() - t0;
  r.buildName = await br(`window.__buildroom.scene.getState().build.name`);
  r.copies = await copies();
  r.issuesAtStart = (await issues()).map((i) => `${i.severity} ${i.kind}`);
  await shot('1-loaded');
  await note('loaded');

  // 2. repair everything repair can fix (panel button, preview, apply)
  if ((await issues()).some((i) => i.fix === 'parts.repair')) {
    await page.locator('aside.panel').getByRole('button', { name: /^Repair \d+ parts?$/ }).first().click().catch(() => page.getByRole('button', { name: /^Repair \d+ parts?$/ }).first().click());
    if (await page.locator('.preview-bar').count() || await page.waitForSelector('.preview-bar', { timeout: 3000 }).then(() => true, () => false)) await apply();
    await settle();
    r.repaired = !(await issues()).some((i) => i.fix === 'parts.repair');
  }

  await note('repaired');
  // 3. parts in the wrong units: the tray's fix focuses the part card's File units; choose inch
  for (const u of (await issues()).filter((i) => i.kind === 'units')) {
    await openIssues(page);
    await page.locator('.tray-list [data-slot=issue-list] > li', { hasText: 'Possibly wrong units' }).first().getByRole('button').last().click();
    await page.waitForTimeout(400);
    const units = page.getByRole('combobox', { name: 'File units' });
    r.unitsFocusedByFix = await units.evaluate((e) => e === document.activeElement).catch(() => false);
    await units.click();
    await page.getByRole('option', { name: 'inch' }).click();
    await settle();
    r.unitsSet = !(await issues()).some((i) => i.kind === 'units' && i.part === u.part);
  }
  await page.keyboard.press('Escape'); await br(`window.__buildroom.select([])`);
  await shot('2-inspected');
  await note('inspected');
  r.issuesAfterInspect = (await issues()).map((i) => `${i.severity} ${i.kind}`);

  // 4. place: auto-nest the whole build
  await br(`window.__buildroom.setStage('place')`);
  await page.waitForTimeout(400);
  const metric = () => page.locator('.vp-metrics').first().textContent().catch(() => '');
  r.metricsBefore = await metric();
  await note('place');
  await page.getByRole('button', { name: /^Auto-nest/ }).first().click();
  await page.waitForFunction(() => /fits|not fit/.test(document.querySelector('.preview-bar')?.textContent ?? ''), null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).click();
  await page.waitForFunction(() => !document.querySelector('.preview-bar'), null, { timeout: 60000 });
  await settle();
  r.metricsAfter = await metric();
  await shot('3-placed');
  await note('placed');

  // 5. validate: green, or what blocks it
  await br(`window.__buildroom.setStage('validate')`);
  await page.waitForTimeout(600);
  const blocking = (await issues()).filter((i) => i.severity === 'error');
  r.blocking = blocking.map((i) => i.kind);
  r.ready = blocking.length === 0;
  await shot('4-validate');
  await note('validate');
  if (!r.ready) return r;

  // 6. export the 3MF and read it back
  await br(`window.__buildroom.setStage('export')`);
  await page.waitForTimeout(600);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download 3MF build' }).click()]);
  const path = '/tmp/first-run-build.3mf';
  await dl.saveAs(path);
  const buf = await readFile(path);
  const m = read3mf(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  r.exported = { file: dl.suggestedFilename(), objects: m.objects.length, items: m.items.length, matchesCopies: m.items.length === await copies() };
  r.totalMs = Date.now() - t0;
  await shot('5-exported');
  return r;
}
