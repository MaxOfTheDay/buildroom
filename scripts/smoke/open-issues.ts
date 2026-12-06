import type { Page } from 'playwright-core';
/** The issues list opens only on request: wait for issues, then open it from its header if it is closed. */
export async function openIssues(page: Page, timeout = 20000) {
  await page.waitForFunction(() => (window as any).__buildroom.issues.getState().issues.length > 0, null, { timeout });
  const trigger = page.getByRole('button', { name: 'Open the issues list' });
  if (await trigger.count()) await trigger.click();
  await page.waitForSelector('.tray-list', { timeout: 5000 });
}
