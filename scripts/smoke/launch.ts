/**
 * Files opened from the system (src/app/launch.ts, manifest `file_handlers`): the manifest lists the formats,
 * a launch into a starting window waits for the restored build and adds to it, a launch into an open window
 * (focus-existing) of a saved build opens it, and Save then writes back to that file without asking where.
 * `launchQueue` is faked (headless Chrome is never an installed app); run with fixtures dropped (CI).
 */
import { readFileSync } from 'node:fs';
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const r: Record<string, unknown> = {};
  const br = <T>(js: string) => page.evaluate(js) as Promise<T>;
  const parts = () => br<number>(`Object.keys(window.__buildroom.scene.getState().build.parts).length`);

  const cdp = await page.context().newCDPSession(page);
  const { data } = await cdp.send('Page.getAppManifest') as { data?: string };
  const manifest = JSON.parse(data ?? '{}');
  const exts = (manifest.file_handlers ?? []).flatMap((h: { accept: Record<string, string[]> }) => Object.values(h.accept).flat());
  r.manifestOpensFormats = ['.stl', '.3mf', '.step'].every((e) => exts.includes(e)) && !exts.includes('.zip');
  r.focusExisting = manifest.launch_handler?.client_mode?.[0] === 'focus-existing';

  const before = await parts();
  r.hasParts = before > 0;
  const project = await br<number[]>(`window.__buildroom.project.blob().then((b) => b.arrayBuffer()).then((a) => [...new Uint8Array(a)])`);
  await page.waitForTimeout(1500); // autosave has the dropped build

  // a fake launchQueue: the system hands a file over as the page starts, and keeps the consumer for later launches
  const stl = [...readFileSync('test/fixtures/' + (process.env.LAUNCH_FIXTURE ?? 'Thin_cap.stl'))];
  // a string, not a function: tsx would wrap named functions in a helper the page doesn't have
  await page.addInitScript(`(() => {
    const stl = ${JSON.stringify(stl)}, project = ${JSON.stringify(project)};
    const handle = (name, bytes, kind = 'file') => ({
      kind, name,
      getFile: async () => new File([new Uint8Array(bytes)], name),
      createWritable: async () => ({ write: async (b) => { window.__written = { name, size: b.size }; }, close: async () => {} }),
    });
    window.__launchFiles = { project: () => [handle('Launched.buildroom.3mf', project), handle('folder', [], 'directory')] };
    // Chrome has a read-only launchQueue of its own
    Object.defineProperty(window, 'launchQueue', { configurable: true, value: { setConsumer: (c) => { window.__launch = c; c({ files: [handle('Launched part.stl', stl)] }); } } });
  })()`);
  await page.reload();
  await page.waitForTimeout(4000);
  r.addedToRestoredBuild = (await parts()) === before + 1;
  r.launchedPartNamed = await br<boolean>(`Object.values(window.__buildroom.scene.getState().build.parts).some((p) => p.name.startsWith('Launched part'))`);

  // a second launch reaches the open window: one saved build opens in place of this one
  await br(`window.__launch({ files: window.__launchFiles.project() })`);
  await page.waitForTimeout(3000);
  r.projectOpened = (await parts()) === before;
  r.keepsFile = await br<boolean>(`(() => { const f = window.__buildroom.project.file(); return f.name === 'Launched.buildroom.3mf' && !!f.handle; })()`);
  await page.locator('.viewport canvas').focus();
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(2500);
  r.savedBackToFile = await br<boolean>(`window.__written?.name === 'Launched.buildroom.3mf' && window.__written.size > 0`);
  return r;
}
