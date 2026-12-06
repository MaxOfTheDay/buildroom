/**
 * Installable app (src/app/install.ts, public/manifest.webmanifest): Chrome finds nothing missing for an
 * install, the font is the app's own Inter (no third-party request), the window title carries the build name,
 * and "Install Buildroom" appears in Settings only once the browser offers an install, and runs its prompt.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const r: Record<string, unknown> = {};
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors') as { installabilityErrors: { errorId: string }[] };
  r.installabilityErrors = installabilityErrors.map((e) => e.errorId);
  // headless runs count as incognito, which never installs; anything else is ours to fix
  r.installable = installabilityErrors.every((e) => e.errorId === 'in-incognito');
  const { url, data, errors } = await cdp.send('Page.getAppManifest') as { url: string; data?: string; errors: unknown[] };
  r.manifestRead = url.endsWith('manifest.webmanifest') && !!data && errors.length === 0;

  r.ownFont = await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('13px "Inter Variable"') && [...document.fonts].some((f) => f.family.includes('Inter Variable') && f.status === 'loaded'); });
  r.noThirdPartyFonts = await page.evaluate(() => performance.getEntriesByType('resource').every((e) => !/fonts\.(googleapis|gstatic)/.test(e.name)));
  r.titleHasBuild = await page.evaluate(() => { const n = (window as any).__buildroom.scene.getState().build.name; return n ? document.title === `${n} · Buildroom` : document.title === 'Buildroom'; });

  const settings = page.getByRole('button', { name: 'Settings' });
  const item = page.getByRole('button', { name: 'Install Buildroom' });
  await settings.click();
  r.hiddenWithoutOffer = (await item.count()) === 0;
  await settings.click(); // close

  // what Chrome fires once it would install: a cancelable event with prompt() and userChoice
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true }) as Event & Record<string, unknown>;
    e.prompt = async () => { (window as any).__prompted = true; };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
    (window as any).__miniInfobarSuppressed = e.defaultPrevented;
  });
  r.miniInfobarSuppressed = await page.evaluate(() => (window as any).__miniInfobarSuppressed);
  await settings.click();
  await item.waitFor({ timeout: 2000 });
  await item.click();
  await page.waitForTimeout(200);
  r.prompted = await page.evaluate(() => (window as any).__prompted === true);
  r.goneOnceInstalled = (await item.count()) === 0; // the menu is still open and follows the change
  return r;
}
