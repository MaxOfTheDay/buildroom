/** Runs the ?bench benchmark headless (software GPU: checks it works, numbers mean nothing). */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  await page.getByRole('button', { name: 'Run benchmark' }).click();
  await page.waitForFunction(() => /Done|Failed/.test(document.querySelector('.panel [aria-live]')?.textContent ?? ''), null, { timeout: 600000, polling: 1000 });
  return page.$$eval('.panel table tbody tr', (trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent).join(' | ')));
}
