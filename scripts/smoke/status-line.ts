/**
 * Status line rules (docs/design-system.md, "Status line"): state, not a manual. Nothing selected = empty line;
 * a selection = its name, plus at most one hint for what a drag on it does (slide in Select and Move, turn in Rotate); never a list of keys.
 * Run with fixtures dropped (CI).
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const line = () => page.evaluate(() => document.querySelector('.vp-hint')?.textContent ?? '');
  const br = (f: string) => page.evaluate(f);
  await br(`window.__buildroom.setStage('place'); window.__buildroom.select([])`);
  await page.waitForTimeout(300);
  const r: Record<string, unknown> = {};
  const idle = await line();
  r.emptyWhenNothingSelected = idle.trim() === '' || /checking|measuring/i.test(idle);
  await br(`(() => { const b = window.__buildroom; b.select([Object.keys(b.scene.getState().build.instances)[0]]); })()`);
  await page.waitForTimeout(300);
  const selected = await line();
  r.oneHintInSelect = /selected\s*Drag the part to slide it · Ctrl snaps 10 mm$/.test(selected.trim());
  await page.locator('canvas').first().focus(); await page.keyboard.press('w'); await page.waitForTimeout(300);
  const moving = await line();
  r.oneHintInMove = /selected\s*Drag the part to slide it · Ctrl snaps 10 mm$/.test(moving.trim());
  r.noKeyList = ![idle, selected, moving].some((t) => /W move|E rotate|F frame|right-click/.test(t));
  r.texts = { idle, selected, moving };
  return r;
}
