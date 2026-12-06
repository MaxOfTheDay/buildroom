/** Place stage: set a build volume, raise quantities, preview auto-nest, apply, check overlaps are gone. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const br = (f: string) => page.evaluate(f);
  await br(`(async () => { const b = window.__buildroom; await b.run('machine.select', { machineId: 'eos-p396' }); await b.run('machine.setBuildVolume', { x: 340, y: 340, z: 600 }); b.setStage('place'); b.select([]);
    const s = b.scene.getState(); for (const p of Object.values(s.build.parts)) await b.run('parts.setQuantity', { partId: p.id, quantity: 25 }); })()`);
  const settle = () => page.waitForFunction(() => !(window as any).__buildroom.issues.getState().checkingPlacement, null, { timeout: 60000 });
  const kinds = () => br(`window.__buildroom.issues.getState().issues.filter((i) => ['collision', 'spacing', 'out-of-volume'].includes(i.kind)).map((i) => i.kind + ' ' + i.title + (i.detail ? ': ' + i.detail : ''))`);
  await page.waitForTimeout(500); await settle();
  const beforeIssues = (await kinds() as string[]).length;
  const total = await br(`Object.keys(window.__buildroom.scene.getState().build.instances).length`);
  const t0 = Date.now();
  await page.getByRole('region', { name: 'Placement' }).getByRole('button', { name: /^Nest all \d+$/ }).click();
  await page.waitForFunction(() => { const t = document.querySelector('.preview-bar')?.textContent ?? ''; return /fits|not fit/.test(t); }, null, { timeout: 60000 });
  const firstMs = Date.now() - t0;
  const first = await page.locator('.preview-bar').textContent();
  await page.waitForTimeout(4000);
  const later = await page.locator('.preview-bar').textContent();
  await page.screenshot({ path: '/tmp/m3-nest-preview.png' });
  await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).click();
  await page.waitForTimeout(500); await settle();
  const issues = await kinds();
  await page.waitForSelector('.xsection svg', { timeout: 20000 });
  await page.locator('.xsection svg').scrollIntoViewIfNeeded();
  const box = (await page.locator('.xsection svg').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.6);
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/tmp/m3-nest-applied.png' });
  const metrics = await page.locator('#build-section').textContent();
  const caption = await page.locator('.xsection figcaption').textContent();
  return { metrics, caption, beforeIssues, total, firstMs, first, later, placementIssues: issues, history: await br(`window.__buildroom.scene.getState().historyLabels.map((h) => h.label).slice(-2)`) };
}
