import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, redo, select, resetScene } from '../src/core/model/store';
import { setScaler } from '../src/core/commands/ops/scale';
import { meshes } from '../src/geometry/client';

let release: () => void = () => {};
let seq = 0;
setScaler(async (meshId) => {
  await new Promise<void>((r) => { release = r; });
  const b = meshes.buffers(meshId)!;
  const id = `mesh_slow_${seq++}`;
  meshes.add(id, b.positions.slice(), [b.lods[0]]);
  return { meshId: id };
});
beforeEach(resetScene);
const st = () => scene.getState();
const tick = () => new Promise((r) => setTimeout(r, 5));

describe('undo while a command runs', () => {
  it('waits for the running command, then undoes it', async () => {
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    await run('parts.setQuantity', { partId: pid, quantity: 3 });
    const original = st().build.parts[pid].meshId;
    select(Object.keys(st().build.instances));
    const scaling = run('parts.scale', { partIds: [pid], factors: [2, 2, 2] });
    await tick();
    undo(); // Ctrl+Z while scaling: must not undo Set quantity underneath it
    expect(Object.keys(st().build.instances)).toHaveLength(3);
    release();
    expect(await scaling).toBe(true);
    await tick();
    // the undo took its turn after the scale, so it undid the scale
    expect(st().build.parts[pid].meshId).toBe(original);
    expect(Object.keys(st().build.instances)).toHaveLength(3);
    expect(st().historyLabels.map((h) => [h.label, h.undone])).toEqual([['Add test box', false], ['Test box × 1 → 3', false], ['Scale Test box to 200 %', true]]);
    redo();
    expect(st().build.parts[pid].meshId).not.toBe(original);
  });

  it('runs at once when nothing is running', async () => {
    await run('debug.addTestBox', { at: [0, 0, 0] });
    undo();
    expect(Object.keys(st().build.instances)).toHaveLength(0);
  });
});
