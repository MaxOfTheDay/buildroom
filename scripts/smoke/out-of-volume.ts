/**
 * Out of volume, end to end: the issue, the parts-list mark and pre-flight follow the geometry, the same answer
 * the part shader draws. A copy against a wall or on the plate is inside, past the wall or under the plate is
 * outside, undo/redo and moving back leave nothing behind, a turned round part near a wall is inside (its turned
 * box corners are not), and a cylinder machine checks the radius.
 * SMOKE_HASH='?debug&noautosave' SMOKE_STEPS=$PWD/scripts/smoke/out-of-volume.ts npx tsx scripts/smoke.ts /tmp/o.png --drop <STLs>
 */
import type { Page } from 'playwright-core';

export default async function (page: Page) {
  const q = <T>(fn: string) => page.evaluate(fn) as Promise<T>;
  const out: Record<string, unknown> = {};
  const shots = process.env.OOV_SHOTS;
  const id = await q<string>(`(() => { const B = window.__buildroom, s = B.scene.getState();
    return Object.values(s.build.instances).find((i) => s.build.parts[i.partId].name.startsWith('Knob')).id; })()`);
  const place = (deg: number, x: number, y = 0, z = 0) => q(`(async () => {
    const B = window.__buildroom, a = ${deg} * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    B.select(['${id}']);
    await B.run('instances.move', { transforms: { '${id}': [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, ${x}, ${y}, ${z}, 1] } });
  })()`);
  const flagged = () => q<boolean>(`window.__buildroom.issues.getState().issues.some((i) => i.kind === 'out-of-volume' && i.instanceId === '${id}')`);
  const rowMark = () => q<boolean>(`(() => { const B = window.__buildroom, s = B.scene.getState(); const name = s.build.parts[s.build.instances['${id}'].partId].name;
    const li = [...document.querySelectorAll('.parts-col-list li')].find((l) => l.textContent.includes(name.replace(/_/g, ' ')) || l.textContent.includes(name));
    return !!li?.querySelector('[data-severity="error"]'); })()`);
  const settle = () => page.waitForTimeout(800);
  const shot = async (name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

  await place(0, 0); await settle();
  // the knob's half width (round about Z) from its box at the centre
  const reach = await q<number>(`window.__buildroom.interaction().selectionBox().max.x`);
  await q(`window.__buildroom.viewport().framePlate(window.__buildroom.interaction().allBox())`);

  await place(0, 170 - reach); await settle();
  out.againstWallInside = !(await flagged());
  await place(0, 170 - reach + 2); await settle();
  out.pastWallFlagged = await flagged();
  out.rowMarked = await rowMark();
  await shot('past-wall');
  await q(`window.__buildroom.undo()`); await settle();
  out.undoClears = !(await flagged()) && !(await rowMark());
  await q(`window.__buildroom.redo()`); await settle();
  out.redoFlags = await flagged();

  // turned 45°: a round part's turned box corners stick out ~0.41 × its radius further than the part
  await place(45, 170 - reach - 0.5); await settle();
  out.turnedRoundInside = !(await flagged());
  await shot('turned-near-wall');

  await place(0, 0, 0, -1); await settle();
  out.belowPlateFlagged = await flagged();
  await place(0, 0, 0, 0); await settle();
  out.backInsideClean = !(await flagged()) && !(await rowMark());

  // a cylinder machine (Ø220): the knob centred is inside, near the rim (diagonal) outside
  await q(`window.__buildroom.run('machine.select', { machineId: 'sintratec-s3-mcu-220' })`); await settle();
  out.cylinderCentreInside = !(await flagged());
  const d = (110 - reach + 2) / Math.SQRT2;
  await place(0, d, d); await settle();
  out.cylinderRimFlagged = await flagged();
  await shot('cylinder-rim');
  const d2 = (110 - reach - 1) / Math.SQRT2;
  await place(0, d2, d2); await settle();
  out.cylinderDiagonalInside = !(await flagged()); // box corners would reach past the rim here
  await q(`window.__buildroom.run('machine.select', { machineId: 'eos-p396' })`); await settle();
  out.machineSwitchBackClean = !(await flagged());
  out.preflightNoVolumeError = await q(`!window.__buildroom.issues.getState().issues.some((i) => i.kind === 'out-of-volume')`);
  out.reach = Math.round(reach * 100) / 100;
  return out;
}
