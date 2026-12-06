/**
 * Parts pane sizing (review "Parts pane width and layout"): at 1024 × 700 the panes give way so the 3D view keeps
 * its floor, X/Y/Z share one row in the part inspector, a value too wide for its field drops a decimal at rest and
 * shows in full (all selected) while editing, and Esc puts the fitted value back. Runs on the sample build.
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  await page.setViewportSize({ width: 1024, height: 700 });
  const B = 'window.__buildroom';
  await page.getByRole('button', { name: /^Try the sample build/ }).click();
  await page.waitForFunction(`Object.keys(${B}.scene.getState().build.instances).length > 0`, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.evaluate(`${B}.setStage('place')`);
  await page.evaluate(`(() => { const b = ${B}.scene.getState().build; ${B}.select(Object.values(b.instances).filter((i) => b.parts[i.partId].name === 'Fragile snowflake').slice(0, 1).map((i) => i.id)); })()`);
  await page.locator('.viewport').hover(); await page.keyboard.press('w'); await page.waitForTimeout(600);
  const r: Record<string, unknown> = {};
  r.viewport = await page.evaluate(`Math.round(document.querySelector('.viewport').getBoundingClientRect().width)`);
  r.viewportKeepsFloor = (r.viewport as number) >= 1024 - 636 - 2;
  r.axisOneRow = await page.evaluate(`getComputedStyle(document.querySelector('.parts-col-inspector .ui-axis-values')).gridTemplateColumns.split(' ').length === 3`);
  r.noAxisClips = await page.evaluate(`[...document.querySelectorAll('.ui-axis-values input')].every((i) => i.scrollWidth <= i.clientWidth)`);
  const y = page.locator('.parts-col-inspector .ui-axis-values input').nth(1);
  const rest = await y.inputValue();
  await y.click(); await page.waitForTimeout(200);
  const editing = await y.inputValue();
  const sel = await y.evaluate((i: HTMLInputElement) => `${i.selectionStart}-${i.selectionEnd}`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  r.values = `${rest} / ${editing} / ${await y.inputValue()}`;
  r.fittedAtRest = editing.length > rest.length;
  r.fullWhileEditing = sel === `0-${editing.length}`;
  r.fittedAgainAfterEsc = (await y.inputValue()) === rest;
  return r;
}
