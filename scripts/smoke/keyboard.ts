/**
 * Keyboard conventions (health review S5, S6): a held Ctrl+D adds one copy, not one per key repeat; Ctrl+S in the
 * build name commits the name and saves it (download in headless Chrome) instead of reaching the browser; view keys work by physical key.
 * Run with SMOKE_HASH='?debug' and fixture parts.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const b = (f: string) => page.evaluate(f);
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 20000 });
  await page.waitForTimeout(1000);
  const count = () => page.evaluate(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length);
  await b(`(() => { const x = window.__buildroom; x.setStage('place'); x.select([Object.keys(x.scene.getState().build.instances)[0]]); })()`);
  await page.locator('.viewport canvas').focus();
  const before = await count();
  await page.keyboard.down('Control');
  for (let i = 0; i < 6; i++) await page.keyboard.down('d'); // the 2nd… are key repeats
  await page.keyboard.up('d');
  await page.keyboard.up('Control');
  await page.waitForTimeout(800);
  const added = (await count()) - before;
  if (added !== 1) throw new Error(`held Ctrl+D added ${added} copies, expected 1`);

  // the view key "1" by physical key (what an AZERTY keyboard sends without Shift)
  const camBefore = await page.evaluate(() => (window as any).__buildroom.viewport().camera.position.toArray());
  await page.locator('.viewport canvas').focus();
  await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: '&', code: 'Digit1', bubbles: true })));
  await page.waitForTimeout(600);
  const camAfter = await page.evaluate(() => (window as any).__buildroom.viewport().camera.position.toArray());
  if (JSON.stringify(camBefore) === JSON.stringify(camAfter)) throw new Error('AZERTY "1" did not change the view');

  await page.evaluate(() => { delete (window as any).showSaveFilePicker; delete (window as any).showOpenFilePicker; }); // headless: downloads
  await page.locator('.buildname [data-slot="editable-name"]').click(); // a click edits the build name
  await page.locator('.buildname input[data-slot="editable-name"]').waitFor();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Key tray');
  // Ctrl+S while typing the name: the name is committed first and is what gets saved; the build is then saved
  const download = page.waitForEvent('download', { timeout: 15000 });
  await page.keyboard.press('Control+s');
  const d = await download;
  await page.waitForTimeout(300);
  const savedIsCurrent = await page.evaluate(() => { const b = (window as any).__buildroom; return b.project.file().build === b.scene.getState().build; });
  if (d.suggestedFilename() !== 'Key_tray.buildroom.3mf') throw new Error(`Ctrl+S in the name field saved ${d.suggestedFilename()}`);
  if (!savedIsCurrent) throw new Error('the build is still marked unsaved after Ctrl+S in the name field');
  return { heldCtrlDAdded: added, savedAs: d.suggestedFilename(), savedIsCurrent };
}
