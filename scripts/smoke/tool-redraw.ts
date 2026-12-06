/**
 * An open part tool keeps a preview to apply when the build changes under it: with Cut, Scale part or Label open, a
 * duplicate (Ctrl+D) or a lock (L) drops the preview (it was computed for the old build) and the tool draws it again,
 * so Enter still applies. Before, the tool stayed open with nothing to apply and Enter did nothing.
 * Run with SMOKE_HASH='?debug' and fixture parts.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const B = 'window.__buildroom';
  await page.waitForFunction(`Object.keys(${B}.scene.getState().build.instances).length > 0`, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  const state = () => page.evaluate(`(() => { const s = ${B}.scene.getState(); return { preview: s.preview?.commandId ?? null, loading: !!s.preview?.loading, history: s.historyLabels.filter((h) => !h.undone).length, error: s.error ?? null }; })()`) as Promise<{ preview: string | null; loading: boolean; history: number; error: string | null }>;
  const waitPreview = (id: string) => page.waitForFunction(`${B}.scene.getState().preview?.commandId === '${id}' && !${B}.scene.getState().preview.loading`, null, { timeout: 15000 }).then(() => true, () => false);
  const out: Record<string, unknown> = {};
  for (const [tool, key, command, change] of [['cut', 'c', 'parts.cut', 'Control+d'], ['scale', 'r', 'parts.scale', 'l'], ['label', 't', 'instances.label', 'l']] as const) {
    await page.evaluate(`(() => { const x = ${B}; x.setStage('inspect'); const s = x.scene.getState(); const i = Object.values(s.build.instances).find((c) => !c.locked); x.select([i.id]); })()`);
    await page.locator('.viewport canvas').focus();
    await page.keyboard.press(key);
    if (tool === 'scale') { // Scale part previews from the first changed value
      const f = page.getByRole('textbox', { name: 'Scale X in percent' }).or(page.getByRole('spinbutton', { name: 'Scale X in percent' })).first();
      await f.fill('120'); await f.press('Tab');
    }
    const opened = await waitPreview(command);
    await page.locator('.viewport canvas').focus();
    await page.keyboard.press(change);
    const back = await waitPreview(command);
    const before = (await state()).history;
    await page.locator('.viewport canvas').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(`!${B}.scene.getState().preview && ${B}.scene.getState().jobs.length === 0`, null, { timeout: 20000 }).catch(() => {});
    const after = await state();
    out[tool] = { opened, back, applied: after.history === before + 1, error: after.error };
    if (!opened || !back || after.history !== before + 1) out[`${tool}Ok`] = false;
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  }
  return out;
}
