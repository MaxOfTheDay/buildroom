/** Place stage: label three copies with preview, apply, export the 3MF and check the engraved objects. */
import type { Page } from 'playwright-core';
import { readFile } from 'node:fs/promises';
import { read3mf } from '../../src/io/importers/3mf';
export default async function (page: Page) {
  const br = (f: string) => page.evaluate(f);
  await br(`(async () => { const b = window.__buildroom; await b.run('machine.select', { machineId: 'eos-p396' }); await b.run('machine.setBuildVolume', { x: 340, y: 340, z: 600 });
    const pid = Object.keys(b.scene.getState().build.parts)[0]; await b.run('parts.setQuantity', { partId: pid, quantity: 3 }); b.select([]); await b.run('instances.arrange');
    b.setStage('place'); b.select(Object.keys(b.scene.getState().build.instances)); })()`);
  await page.locator('.vp-parttools').getByRole('button', { name: 'Label', exact: true }).click();
  await page.getByRole('button', { name: 'Preview labels' }).click();
  await page.waitForFunction(() => /Labelling/.test(document.querySelector('.preview-bar')?.textContent ?? ''), null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const bar = await page.locator('.preview-bar').textContent();
  await br(`(() => { const v = window.__buildroom.viewport(); v.frameBox(window.__buildroom.interaction().selectionBox()); })()`);
  await page.waitForTimeout(800);
  await page.screenshot({ path: '/tmp/m4-label-preview.png' });
  await page.locator('.preview-bar').getByRole('button', { name: 'Apply' }).click();
  await page.waitForTimeout(800);
  const labels = await br(`Object.values(window.__buildroom.scene.getState().build.instances).map((i) => i.label?.text)`);
  await br(`(() => { window.__buildroom.select([]); window.__buildroom.setStage('export'); })()`);
  await page.waitForFunction(() => !document.querySelector('[data-slot="issue-note"]'), null, { timeout: 60000 });
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('button', { name: 'Download 3MF build' }).click()]);
  await dl.saveAs('/tmp/m4-labelled.3mf');
  const buf = await readFile('/tmp/m4-labelled.3mf');
  const m = read3mf(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  return { bar, labels, objects: m.objects.map((o) => `${o.name} (${o.mesh.indices.length / 3} tris)`) };
}
