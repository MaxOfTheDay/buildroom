import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, select, resetScene } from '../src/core/model/store';
import { setScaler } from '../src/core/commands/ops/scale';
import { meshes } from '../src/geometry/client';

let seq = 0;
setScaler(async (meshId, f) => {
  const b = meshes.buffers(meshId)!;
  const p = b.positions.slice();
  for (let k = 0; k < p.length; k += 3) { p[k] *= f[0]; p[k + 1] *= f[1]; p[k + 2] *= f[2]; }
  const id = `mesh_scaled_${seq++}`;
  meshes.add(id, p, [b.lods[0]]);
  return { meshId: id };
});
beforeEach(resetScene);
const st = () => scene.getState();

describe('scale part', () => {
  it('scales every copy through a new mesh, undo restores it', async () => {
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    await run('parts.setQuantity', { partId: pid, quantity: 2 });
    const before = st().build.parts[pid].meshId;
    const size = (id: string) => { const b = meshes.info(id)!.bounds; return b.max.map((v, k) => +(v - b.min[k]).toFixed(3)); };
    const s0 = size(before);
    select(Object.keys(st().build.instances));
    expect(await run('parts.scale', { partIds: [pid], factors: [1.02, 1.02, 1.01] })).toBe(true);
    const after = st().build.parts[pid].meshId;
    expect(after).not.toBe(before);
    expect(size(after)).toEqual([+(s0[0] * 1.02).toFixed(3), +(s0[1] * 1.02).toFixed(3), +(s0[2] * 1.01).toFixed(3)]);
    undo();
    expect(st().build.parts[pid].meshId).toBe(before);
    expect(await run('parts.scale', { partIds: [pid], factors: [0, 1, 1] })).toBe(false);
    expect(st().error).toMatch(/Use 1 % to/);
  });
});
