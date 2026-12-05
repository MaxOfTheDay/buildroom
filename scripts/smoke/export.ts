/** Export stage: arrange inside the volume, wait for a green pre-flight, download the 3MF and read it back. */
import type { Page } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import { read3mf } from '../../src/io/importers/3mf';
export default async function (page: Page) {
  const br = (f: string) => page.evaluate(f);
  await br(`(async () => { const b = window.__buildroom; await b.run('machine.select', { machineId: 'eos-p396' }); await b.run('machine.setBuildVolume', { x: 340, y: 340, z: 600 }); b.select([]); await b.run('instances.arrange'); b.setStage('export'); })()`);
  await page.waitForFunction(() => !document.querySelector('[data-slot="issue-note"]'), null, { timeout: 60000 });
  await page.screenshot({ path: '/tmp/m4-export.png' });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download 3MF build' }).click()]);
  const path = '/tmp/m4-build.3mf';
  await dl.saveAs(path);
  const buf = await readFile(path);
  const m = read3mf(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  const names: string[] = [];
  page.on('download', (d) => names.push(d.suggestedFilename()));
  await page.getByRole('button', { name: 'Download all' }).click();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: '/tmp/m4-export-all.png' });
  return { all: names, file: dl.suggestedFilename(), bytes: buf.length, objects: m.objects.length, items: m.items.length, instances: await br(`Object.keys(window.__buildroom.scene.getState().build.instances).length`) };
}
