import type { Page } from 'playwright-core';
export default async function (page: Page) {
  await page.evaluate(() => (window as any).__buildroom.setStage('place'));
  // put the second copy on top of the first: overlap
  const ids: string[] = await page.evaluate(() => Object.keys((window as any).__buildroom.scene.getState().build.instances));
  await page.evaluate(async ([a, b]: string[]) => { const br = (window as any).__buildroom; const s = br.scene.getState(); const m = Array.from(s.build.instances[a].transform as ArrayLike<number>); m[12] += 5; await br.run('instances.move', { transforms: { [b]: m } }); }, ids);
  await page.waitForFunction(() => document.body.textContent!.includes('Overlaps'), null, { timeout: 15000 });
  await page.screenshot({ path: '/tmp/m3-overlap.png' });
  const issues = await page.evaluate(() => [...document.querySelectorAll('.tray-list tr, [data-issue]')].map((e) => e.textContent).slice(0, 5));
  return { issues };
}
