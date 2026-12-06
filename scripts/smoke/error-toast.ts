/**
 * Errors show over the viewport, also with the parts list hidden, and stay until dismissed; a result toast
 * waits while the pointer is on it. Run with SMOKE_HASH='?debug' and no files.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const hide = page.getByRole('button', { name: 'Hide parts' });
  if (await hide.count()) await hide.first().click();
  await page.evaluate(() => (window as any).__buildroom.scene.setState({ error: 'Scale part failed: test error' }));
  const toast = page.locator('.vp-toast.error');
  await toast.waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(7000); // longer than a result toast lasts
  if (!(await toast.isVisible())) throw new Error('error toast went away by itself');
  await toast.getByRole('button', { name: 'Dismiss' }).click();
  await toast.waitFor({ state: 'detached', timeout: 2000 });
  if (await page.evaluate(() => (window as any).__buildroom.scene.getState().error)) throw new Error('error not cleared');

  await page.evaluate(() => (window as any).__buildroom.announce?.('Test result'));
  const res = page.locator('.vp-toast:not(.error)');
  if (await res.count()) {
    await res.hover();
    await page.waitForTimeout(7000);
    if (!(await res.isVisible())) throw new Error('result toast closed while hovered');
  }
  console.log('error toast ok');
}
