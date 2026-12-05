import { describe, expect, it, vi, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, select, resetScene } from '../src/core/model/store';
import { instanceBounds } from '../src/core/model/bounds';
import { meshes } from '../src/geometry/client';

beforeEach(resetScene);
const st = () => scene.getState();
const ids = () => Object.keys(st().build.instances);
const box = (id: string) => instanceBounds(meshes.info(st().build.parts[st().build.instances[id].partId].meshId)!, st().build.instances[id].transform)!;

async function onePart() {
  await run('machine.select', { machineId: 'generic-sls' });
  await run('machine.setBuildVolume', { x: 300, y: 300, z: 300 });
  await run('debug.addTestBox', { at: [0, 0, 0] });
  return Object.keys(st().build.parts)[0];
}

describe('quantities and locking', () => {
  it('adds copies in free spots and removes the newest first, with undo', async () => {
    const pid = await onePart();
    expect(await run('parts.setQuantity', { partId: pid, quantity: 5 })).toBe(true);
    expect(ids()).toHaveLength(5);
    expect(st().build.parts[pid].quantity).toBe(5);
    const boxes = ids().map(box);
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      const A = boxes[a], B = boxes[b];
      expect(A.max[0] <= B.min[0] || B.max[0] <= A.min[0] || A.max[1] <= B.min[1] || B.max[1] <= A.min[1]).toBe(true);
    }
    for (const b of boxes) expect(b.min[2]).toBeCloseTo(0, 4);
    const first = ids()[0];
    // more than a second later, so it is its own undo step (quick steps merge)
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 2000);
    await run('parts.setQuantity', { partId: pid, quantity: 2 });
    vi.useRealTimers();
    expect(ids()).toHaveLength(2);
    expect(ids()).toContain(first);
    undo();
    expect(ids()).toHaveLength(5);
    expect(await run('parts.setQuantity', { partId: pid, quantity: 0 })).toBe(false);
  });

  it('keeps locked copies when lowering the quantity and in transforms', async () => {
    const pid = await onePart();
    await run('parts.setQuantity', { partId: pid, quantity: 3 });
    const [a, b, c] = ids();
    select([b, c]);
    await run('instances.setLocked');
    expect(st().build.instances[b].locked).toBe(true);
    await run('parts.setQuantity', { partId: pid, quantity: 2 });
    expect(ids().sort()).toEqual([b, c].sort());
    expect(await run('parts.setQuantity', { partId: pid, quantity: 1 })).toBe(false);
    expect(st().error).toMatch(/Unlock/);
    expect(a).toBeTruthy();
    select([b]);
    await run('instances.setLocked');
    expect(st().build.instances[b].locked).toBe(false);
  });
});
