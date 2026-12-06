/** Validate stage: overlap two parts (blocked), fix by moving, then ready. The header's Export button turns primary when ready. */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const br = (f: string) => page.evaluate(f);
  await br(`(async () => { const b = window.__buildroom; await b.run('machine.select', { machineId: 'eos-p396' }); await b.run('machine.setBuildVolume', { x: 340, y: 340, z: 600 }); b.select([]); b.setStage('validate');
    const ids = Object.keys(b.scene.getState().build.instances); b.select(ids); const m = Array.from(b.scene.getState().build.instances[ids[0]].transform); m[12] += 3; await b.run('instances.move', { transforms: { [ids[1]]: m } }); })()`);
  const settle = () => page.waitForFunction(() => !(window as any).__buildroom.issues.getState().checkingPlacement, null, { timeout: 30000 });
  await page.waitForTimeout(600); await settle(); await page.waitForTimeout(300);
  const blocked = await page.locator('[data-slot=issue-list][aria-label=Checks]').textContent();
  const head = () => page.locator('.panel-head').evaluate((h) => ({ status: h.querySelector('.status')?.textContent, primary: h.querySelector('button')?.getAttribute('data-variant') }));
  const blockedHead = await head();
  await page.screenshot({ path: '/tmp/m4-validate-blocked.png' });
  await br(`window.__buildroom.run('instances.arrange')`);
  await page.waitForTimeout(600); await settle(); await page.waitForTimeout(300);
  await page.screenshot({ path: '/tmp/m4-validate-ready.png' });
  return { blocked, blockedHead, readyHead: await head(), rail: await page.locator('.rail').textContent() };
}
