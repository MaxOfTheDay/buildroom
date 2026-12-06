/**
 * Space and scrolling (docs/design-system.md "Space and scrolling"): the parts list hugs its rows and the selected
 * part follows right under it; when both need more than the column has they share it and each scrolls on its own;
 * list rows never squeeze; no scroll region sits inside another; the stage status has its own line.
 * Run with the CI fixtures dropped (8 parts).
 */
import type { Page } from 'playwright-core';

const SCROLLERS = `(() => {
  const all = [...document.querySelectorAll('.app *')].filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1);
  return { count: all.length, nested: all.filter((e) => all.some((o) => o !== e && o.contains(e))).map((e) => e.className.toString()) };
})()`;
const BOX = (sel: string) => `(() => { const e = document.querySelector('${sel}'); if (!e) return null; const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: r.height, sh: e.scrollHeight }; })()`;
type Box = { top: number; bottom: number; h: number; sh: number } | null;

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  const box = (sel: string) => page.evaluate(BOX(sel)) as Promise<Box>;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(`window.__buildroom.select([])`);
  await page.waitForTimeout(300);
  const list = await box('.parts-col-list');
  out.listHugsRows = !!list && Math.abs(list.h - list.sh) <= 1;
  // select a part: the inspector starts where the list ends, nothing empty between them
  await page.locator('.parts-col-list li button.name').first().click();
  await page.waitForTimeout(400);
  const [l2, i2] = [await box('.parts-col-list'), await box('.parts-col-inspector')];
  out.inspectorUnderList = !!l2 && !!i2 && Math.abs(i2.top - l2.bottom) <= 1;
  out.stageStatusOwnLine = await page.evaluate(`(() => { const h = document.querySelector('.panel-head h2'), s = document.querySelector('.panel-head .status'); return !!h && !!s && s.getBoundingClientRect().top >= h.getBoundingClientRect().bottom - 1; })()`);
  // a short window with Move on: both need more than there is, so they share and scroll, each on its own
  await page.setViewportSize({ width: 1280, height: 540 });
  await page.locator('.viewport canvas').first().focus();
  await page.keyboard.press('w');
  await page.waitForTimeout(500);
  const [l3, i3] = [await box('.parts-col-list'), await box('.inspector-body')];
  out.listKeepsFourRows = !!l3 && l3.h >= 4 * 31 - 2;
  out.inspectorKeepsRoom = !!i3 && i3.h >= 100;
  out.rowsNotSqueezed = await page.evaluate(`[...document.querySelectorAll('.parts-col-list li')].every((li) => Math.round(li.getBoundingClientRect().height) === 30)`);
  const s = await page.evaluate(SCROLLERS) as { count: number; nested: string[] };
  out.scrollers = s.count;
  out.noNestedScrollers = s.nested.length === 0;
  if (s.nested.length) out.nested = s.nested;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.keyboard.press('v');
  return out;
}
