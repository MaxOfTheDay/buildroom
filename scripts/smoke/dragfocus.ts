/** No focus ring on the viewport after a click + key; the file-drop target only for files dragged in from outside. */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const out: Record<string, unknown> = {};
  const canvas = page.locator('.viewport canvas').first();
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + 30, box.y + box.height - 60); // empty space
  await page.keyboard.press('w');
  await page.keyboard.press('e');
  out.ringAfterClickAndKeys = await q(`getComputedStyle(document.querySelector('.viewport canvas')).outlineStyle`);
  // Tab into the canvas (Shift+Tab out, Tab back): the ring shows
  await page.keyboard.press('Shift+Tab');
  for (let i = 0; i < 12 && !(await q<boolean>(`document.activeElement === document.querySelector('.viewport canvas')`)); i++) await page.keyboard.press('Tab');
  out.ringAfterTab = await q(`document.activeElement === document.querySelector('.viewport canvas') ? getComputedStyle(document.activeElement).outlineStyle + ' ' + JSON.stringify(document.activeElement.dataset) : 'not focused: ' + document.activeElement.tagName`);
  const drag = (kind: string) => q(`(() => {
    const dt = new DataTransfer();
    if ('${kind}' === 'text') dt.setData('text/plain', 'hello'); else dt.items.add(new File(['solid x'], 'x.stl'));
    const el = document.querySelector('.viewport');
    el.dispatchEvent(new DragEvent('dragenter', { bubbles: true, dataTransfer: dt }));
    return new Promise((r) => setTimeout(() => { const shown = !!document.querySelector('.vp-drop');
      el.dispatchEvent(new DragEvent('dragleave', { bubbles: true, dataTransfer: dt }));
      setTimeout(() => r({ shown, clearedAfterLeave: !document.querySelector('.vp-drop') }), 50); }, 50));
  })()`);
  out.textDrag = await drag('text');
  out.fileDrag = await drag('file');
  // a drag that starts in the page never counts, even with files
  await q(`window.dispatchEvent(new DragEvent('dragstart', { bubbles: true }))`);
  out.internalDrag = await drag('file');
  await q(`window.dispatchEvent(new DragEvent('dragend', { bubbles: true }))`);
  return out;
}
