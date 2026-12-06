/**
 * Inputs (docs/design-system.md "Inputs"): one quiet field look and scrubbing on the axis letter.
 * Selects a copy, turns on Move, then checks on the Position X field: no border at rest, a border on hover,
 * accent while editing; a sideways drag on the "X" commits exactly one move by step per 4 px; Esc during a
 * scrub puts the value back and commits nothing.
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const id = await q<string>(`(() => { const B = window.__buildroom, s = B.scene.getState();
    const id = Object.keys(s.build.instances)[0]; B.select([id]); return id; })()`);
  await page.waitForTimeout(200);
  await page.keyboard.press('w');
  await page.waitForTimeout(300);
  const input = page.getByRole('textbox', { name: 'Position X' });
  out.fieldFound = await input.count() === 1;
  if (!out.fieldFound) return out;
  const control = input.locator('xpath=ancestor::*[contains(@class,"ui-control")][1]');
  const look = () => control.evaluate((e) => { const c = getComputedStyle(e); return { border: c.borderTopColor, bg: c.backgroundColor, h: e.getBoundingClientRect().height }; });
  const panelBg = await page.evaluate(() => getComputedStyle(document.querySelector('.inspector') ?? document.body).backgroundColor);
  await page.mouse.move(5, 5);
  const rest = await look();
  out.restHasNoBorder = /rgba\(0, 0, 0, 0\)|transparent/.test(rest.border);
  out.restIsFilled = rest.bg !== panelBg && !/rgba\(0, 0, 0, 0\)/.test(rest.bg);
  out.rowHeight = rest.h === 28;
  await input.hover();
  const hover = await look();
  out.hoverShowsBorder = hover.border !== rest.border;
  await input.focus();
  const editing = await look();
  out.editingDiffers = editing.border !== hover.border && editing.bg !== rest.bg;
  await page.keyboard.press('Escape');
  await page.mouse.move(5, 5);

  const x = () => q<number>(`window.__buildroom.scene.getState().build.instances['${id}'].transform[12]`);
  const entries = () => q<number>(`window.__buildroom.scene.getState().historyLabels.filter((h) => !h.undone).length`);
  const x0 = await x(), n0 = await entries();
  const tag = control.locator('[data-scrub]');
  const box = await tag.boundingBox();
  out.scrubHandle = !!box;
  if (!box) return out;
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(cx + i * 4, cy); await page.waitForTimeout(15); }
  out.liveTextWhileScrubbing = (await input.inputValue()) !== '';
  await page.mouse.up();
  await page.waitForTimeout(600);
  out.scrubMovedBy = +((await x()) - x0).toFixed(2);
  out.scrubMovesTenSteps = Math.abs((out.scrubMovedBy as number) - 10) < 0.01;
  out.scrubIsOneCommand = (await entries()) === n0 + 1;
  // Esc during a scrub cancels it
  const x1 = await x(), n1 = await entries();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) { await page.mouse.move(cx - i * 4, cy); await page.waitForTimeout(15); }
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForTimeout(400);
  out.escCancelsScrub = (await x()) === x1 && (await entries()) === n1;
  return out;
}
