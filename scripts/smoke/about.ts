/** About Buildroom: Settings › About opens the dialog with version and the licences link, and the page exists. */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const out: Record<string, unknown> = {};
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: '/tmp/about-settings.png' });
  await page.getByRole('button', { name: 'About Buildroom' }).click();
  await page.waitForTimeout(300);
  const dialog = page.getByRole('dialog', { name: 'Buildroom' });
  out.dialog = await dialog.isVisible();
  out.settingsClosed = !(await page.getByRole('dialog', { name: 'Settings' }).isVisible().catch(() => false));
  out.text = (await dialog.textContent())?.replace(/\s+/g, ' ');
  await page.screenshot({ path: '/tmp/about-dialog.png' });
  const href = await dialog.getByRole('link', { name: 'Third-party licences' }).getAttribute('href');
  const res = await page.request.get(new URL(href!, page.url()).toString());
  out.licencesPage = res.status();
  out.mentionsOcct = (await res.text()).includes('occt-import-js');
  await page.keyboard.press('Escape');
  // the dialog animates out: wait for it to go (a fixed 200 ms raced the exit animation on a loaded CI runner)
  out.closed = await dialog.waitFor({ state: 'hidden', timeout: 3000 }).then(() => true, () => false);
  return out;
}
