/**
 * Cross-section graph (Place › Build detail) on the sample build: layers are drawn as steps in % of the plate
 * (the slice through the candy canes' equator at 4–5 mm is not empty); hovering a layer names it; a click opens
 * the section view cut at that layer's middle; Shift+↑ on the focused graph moves the cut 10 mm; Whole volume
 * shows the machine's height; selecting a part draws its layers as a band and names it; steps of more than 2 % of the
 * plate are marked and named on hover; a press-and-drag moves the cut and draws no focus ring (only the keyboard
 * does), Esc during the drag puts the cut back. Run without --drop (it adds the sample build). SMOKE_SHOT_DIR saves screenshots.
 */
import type { Page } from 'playwright-core';
export default async function (page: Page) {
  const dir = process.env.SMOKE_SHOT_DIR;
  const out: Record<string, unknown> = {};
  await page.evaluate(() => (window as any).__buildroom.run('machine.select', { machineId: 'eos-p396' }));
  await page.getByRole('button', { name: /sample build/i }).first().click();
  await page.waitForFunction(() => Object.keys((window as any).__buildroom.scene.getState().build.instances).length > 0, null, { timeout: 30000 });
  await page.keyboard.press('Alt+2');
  await page.waitForSelector('.xsection svg', { timeout: 30000 });
  await page.waitForTimeout(1500);
  const svg = page.locator('.xsection svg');
  const ticks = () => page.evaluate(() => [...document.querySelectorAll('.xsection .tick')].map((t) => t.textContent));
  const caption = () => page.evaluate(() => document.querySelector('.xsection figcaption')?.textContent ?? '');
  const cutTag = () => page.evaluate(() => [...document.querySelectorAll('button.tag')].map((t) => t.textContent).find((t) => t?.startsWith('Z'))?.split('·')[0].trim() ?? '');
  const t0 = await ticks();
  out.percentAxis = t0.some((t) => t?.endsWith('%'));
  out.stepsDrawn = await page.evaluate(() => (document.querySelector('.xsection .line')?.getAttribute('d')?.split('L').length ?? 0) > 100);
  out.restCaption = /of 600 mm high/.test(await caption());
  const b = (await svg.boundingBox())!;
  const top = Number(t0.filter((t) => !t?.endsWith('%')).map((t) => parseFloat(t ?? '')).reduce((m, v) => Math.max(m, v), 0));
  // viewBox 280 × 200, plot from y = 8 to 180
  const yAt = (z: number) => b.y + ((180 - (z / top) * 172) / 200) * b.height;
  await page.mouse.move(b.x + b.width * 0.6, yAt(4.5));
  await page.waitForTimeout(300);
  const c45 = await caption();
  out.hoverNamesLayer = c45.startsWith('4–5 mm');
  out.canesCounted = parseFloat(c45.split('·')[1] ?? '0') > 4; // 6 % of plate; the old slicer gave 1.6 %
  await page.mouse.move(b.x + b.width * 0.6, yAt(20.5));
  await page.waitForTimeout(300);
  out.hoverPeak = (await caption()).startsWith('20–21 mm');
  await page.mouse.click(b.x + b.width * 0.6, yAt(20.5));
  await page.waitForTimeout(800);
  out.clickCuts = (await cutTag()).replace(/\s/g, '') === 'Z20.5';
  await svg.focus();
  await page.keyboard.press('Shift+ArrowUp');
  await page.waitForTimeout(500);
  out.keyMovesCut = (await cutTag()).replace(/\s/g, '') === 'Z30.5';
  out.cutLine = await page.evaluate(() => !!document.querySelector('.xsection .cut'));
  const ring = () => page.evaluate(() => getComputedStyle(document.querySelector('.xsection svg')!).outlineStyle !== 'none');
  out.keyboardRing = await ring(); // focused from the keyboard (Shift+↑): the ring shows
  // a fresh press (focus elsewhere first, as after using the viewport) on 20.5, dragged up to 40.5: the cut
  // follows, the graph gets no ring, nothing is selected
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(b.x + b.width * 0.6, yAt(20.5));
  await page.mouse.down();
  out.pressCuts = (await cutTag()).replace(/\s/g, '') === 'Z20.5';
  await page.mouse.move(b.x + b.width * 0.6, yAt(40.5), { steps: 8 });
  out.dragMovesCut = (await cutTag()).replace(/\s/g, '') === 'Z40.5';
  out.noRingWhileDragging = !(await ring());
  out.nothingSelected = await page.evaluate(() => String(getSelection()) === '');
  await page.mouse.up();
  out.noRingAfterDrag = !(await ring());
  await page.mouse.move(b.x + b.width * 0.6, yAt(60.5));
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.6, yAt(70.5), { steps: 4 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  out.escPutsCutBack = (await cutTag()).replace(/\s/g, '') === 'Z40.5';
  await page.mouse.click(b.x + b.width * 0.6, yAt(30.5)); // back to 30.5 for the shot below
  if (dir) await page.screenshot({ path: `${dir}/cross-section-cut.png` });
  await page.getByRole('radio', { name: 'Whole volume' }).click();
  await page.waitForTimeout(300);
  out.wholeVolume = (await ticks()).includes('600');
  if (dir) await page.locator('#build-section').screenshot({ path: `${dir}/cross-section-volume.png` });
  await page.getByRole('radio', { name: 'Parts' }).click();
  // jump marks: each is a step of more than 2 % of the plate; hovering its layer names the change
  const jumps = await page.evaluate(() => [...document.querySelectorAll('.xsection .jump')].map((l) => Number(l.getAttribute('y1'))));
  out.jumpCount = jumps.length;
  if (jumps.length) {
    await page.mouse.move(b.x + b.width * 0.6, b.y + ((jumps[0] - 0.8) / 200) * b.height);
    await page.waitForTimeout(300);
    out.jumpNamed = /% from the layer below/.test(await caption());
  }
  // select one copy of a part: its part's layers become the band, the rest goes grey
  const part = await page.evaluate(() => {
    const br = (window as any).__buildroom, s = br.scene.getState();
    const inst = Object.values(s.build.instances as Record<string, { id: string; partId: string }>).find((i) => /cane/i.test(s.build.parts[i.partId].name))!;
    br.scene.setState({ selection: [inst.id] });
    return s.build.parts[inst.partId].name as string;
  });
  await page.mouse.move(b.x - 40, b.y - 40);
  await page.waitForTimeout(400);
  out.bandDrawn = await page.evaluate(() => !!document.querySelector('.xsection.has-band .band-line'));
  out.bandCaption = (await caption()).startsWith(part);
  const b2 = (await svg.boundingBox())!;
  await page.mouse.move(b2.x + b2.width * 0.6, b2.y + ((180 - (4.5 / top) * 172) / 200) * b2.height);
  await page.waitForTimeout(300);
  out.bandHover = (await caption()).includes(`${part} `);
  if (dir) await page.locator('#build-section').screenshot({ path: `${dir}/cross-section-band.png` });
  return out;
}
