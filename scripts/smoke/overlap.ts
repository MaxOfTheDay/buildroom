/** Overlap check: put two copies 5 mm apart at the plate centre (drop Knob + Lever_arm; Housing_top has a cavity that legitimately holds a part). */
import type { Page } from 'playwright-core';
import { openIssues } from './open-issues';
export default async function (page: Page) {
  await page.evaluate(() => (window as any).__buildroom.setStage('place'));
  // put the second copy on top of the first: overlap
  const ids: string[] = await page.evaluate(() => Object.keys((window as any).__buildroom.scene.getState().build.instances));
  // a at the plate centre, b 5 mm beside it: overlap (selected, since batch import selects nothing)
  await page.evaluate(`(async () => { const br = window.__buildroom; const [a, b] = ${JSON.stringify(ids)}; br.select([a, b]);
    const at = (x) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];
    await br.run('instances.move', { transforms: { [a]: at(0), [b]: at(5) } }); })()`);
  await page.waitForFunction(() => (window as any).__buildroom.issues.getState().issues.some((i: { kind: string }) => i.kind === 'collision'), null, { timeout: 15000 });
  await openIssues(page);
  await page.screenshot({ path: '/tmp/m3-overlap.png' });
  const issues = await page.evaluate(() => [...document.querySelectorAll('.tray-list [data-slot=issue-list] > li, [data-issue]')].map((e) => e.textContent).slice(0, 5));
  return { issues };
}
