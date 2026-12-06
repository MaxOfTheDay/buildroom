/**
 * What's new (src/app/whats-new.ts): after an update the top bar's reserved slot offers the merged pull requests
 * since the version seen last; it never opens by itself, is gone once closed and after the next start, and a
 * first visit shows nothing. About shows the date version and the recent changes. Changes are plain lines (no links
 * to GitHub) and every link on screen opens beside the app (ExternalLink). Needs git history at build.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const r: Record<string, unknown> = {};
  const button = page.getByRole('button', { name: "What's new" });
  r.firstVisitQuiet = (await button.count()) === 0;

  await page.evaluate(() => localStorage.setItem('buildroom.seenVersion', '0000000')); // an older version ran here
  await page.reload();
  await page.waitForTimeout(2000);
  r.offered = (await button.count()) === 1;
  r.notOpenedByItself = (await page.getByRole('dialog', { name: "What's new" }).count()) === 0;
  await button.click();
  const list = page.getByRole('dialog', { name: "What's new" });
  await list.waitFor({ timeout: 2000 });
  r.heading = await list.getByText(/^Updated to \d{4}\.\d{2}\.\d{2} \([0-9a-f]{7}\)$/).isVisible();
  r.lines = await list.locator('li').count();
  r.listsChanges = (r.lines as number) > 0 && (r.lines as number) <= 5;
  // the lines are the notes: no pull request links that would take people to GitHub, out of the app
  r.noLinksOut = (await list.locator('a').count()) === 0;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  r.goneOnceClosed = (await button.count()) === 0;
  await page.reload();
  await page.waitForTimeout(2000);
  r.goneNextStart = (await button.count()) === 0;

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'About Buildroom' }).click();
  const about = page.getByRole('dialog', { name: 'Buildroom' });
  await about.waitFor({ timeout: 2000 });
  r.dateVersion = await about.getByText(/^\d{4}\.\d{2}\.\d{2}$/).isVisible();
  r.aboutRecentChanges = (await about.locator('li').count()) > 0;
  r.aboutNoPullLinks = (await about.locator('a[href*="github.com"]').count()) === 0;
  // every link in the app opens beside it (ExternalLink): none may navigate the app window away
  r.linksOpenBeside = await page.evaluate(() => [...document.querySelectorAll('a[href]')]
    .every((a) => a.getAttribute('target') === '_blank' && /noopener/.test(a.getAttribute('rel') ?? '')));
  r.linksMarked = await page.evaluate(() => [...document.querySelectorAll('a[href]')].every((a) => a.classList.contains('external-link')));
  return r;
}
