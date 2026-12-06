import { describe, expect, it } from 'vitest';
import { cutMesh } from '../src/geometry/cut';
import { boxMesh } from '../src/geometry/client';
import { bounds } from '../src/geometry/mesh';
import { analyzeMesh } from '../src/geometry/analysis';

describe('plane cut', () => {
  it('splits a box into two closed pieces at the plane', async () => {
    const { above, below } = await cutMesh(boxMesh(10, 20, 30), 'z', 12);
    expect(bounds(below!).min[2]).toBeCloseTo(0, 4);
    expect(bounds(below!).max[2]).toBeCloseTo(12, 4);
    expect(bounds(above!).min[2]).toBeCloseTo(12, 4);
    expect(bounds(above!).max[2]).toBeCloseTo(30, 4);
    for (const m of [above!, below!]) expect(analyzeMesh(m).watertight).toBe(true);
  });

  it('returns one piece when the plane misses, and refuses open meshes', async () => {
    const r = await cutMesh(boxMesh(10, 10, 10), 'x', 50);
    expect(r.above).toBeUndefined();
    expect(r.below).toBeDefined();
    const open = boxMesh(10, 10, 10);
    await expect(cutMesh({ positions: open.positions, indices: open.indices.slice(3) }, 'z', 5)).rejects.toThrow(/Repair/);
  });
});

describe('cut command', () => {
  it('replaces every copy with one copy of each piece: bottom in place, top beside it on the plate; undo restores', async () => {
    await import('../src/core/commands');
    const { scene, run, undo, select, resetScene } = await import('../src/core/model/store');
    const { setCutter } = await import('../src/core/commands/ops/cut');
    const { meshes } = await import('../src/geometry/client');
    let n = 0;
    setCutter(async (meshId, axis, offset) => {
      const b = meshes.buffers(meshId)!;
      const r = await cutMesh({ positions: b.positions, indices: b.lods[0] }, axis, offset);
      // re-centred like the worker does: XY centre at 0, lowest point at 0, `offset` = where that was
      const pieces = (['below', 'above'] as const).filter((s) => r[s]).map((side) => {
        const m = r[side]!, b = bounds(m), offset: [number, number, number] = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2]];
        const positions = m.positions.map((v, k) => v - offset[k % 3]);
        const id = `mesh_cut_${n++}`; meshes.addMesh(id, { positions, indices: m.indices }); return { side, meshId: id, offset };
      });
      return { pieces };
    });
    resetScene();
    const st = () => scene.getState();
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    await run('parts.setQuantity', { partId: pid, quantity: 2 });
    const transforms = Object.values(st().build.instances).map((i) => Array.from(i.transform).join(','));
    const h = meshes.info(st().build.parts[pid].meshId)!.bounds.max[2];
    select(Object.keys(st().build.instances));
    expect(await run('parts.cut', { partId: pid, axis: 'z', offset: h / 2 })).toBe(true);
    const parts = Object.values(st().build.parts);
    expect(parts.map((p) => p.name).sort()).toEqual(['Test box (bottom)', 'Test box (top)'].sort());
    expect(Object.keys(st().build.instances)).toHaveLength(4);
    const { worldBounds } = await import('../src/core/model/bounds');
    const boxes = (name: string) => Object.values(st().build.instances).filter((i) => st().build.parts[i.partId].name === name)
      .map((i) => worldBounds(meshes.info(st().build.parts[i.partId].meshId)!.bounds, i.transform));
    const bottoms = boxes('Test box (bottom)'), tops = boxes('Test box (top)');
    // every piece rests on the plate, a re-centred piece's position is its own bottom centre
    for (const b of [...bottoms, ...tops]) expect(b.min[2]).toBeCloseTo(0, 4);
    // bottoms stay where their copies were
    expect(new Set(Object.values(st().build.instances).filter((i) => st().build.parts[i.partId].name === 'Test box (bottom)').map((i) => `${i.transform[12]},${i.transform[13]}`)))
      .toEqual(new Set(transforms.map((t) => t.split(',').slice(12, 14).join(','))));
    // no two pieces overlap on the plate
    const all = [...bottoms, ...tops];
    for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
      const o = all[a].min[0] < all[b].max[0] && all[b].min[0] < all[a].max[0] && all[a].min[1] < all[b].max[1] && all[b].min[1] < all[a].max[1];
      expect(o).toBe(false);
    }
    expect(st().selection).toHaveLength(4);
    undo();
    expect(Object.keys(st().build.parts)).toEqual([pid]);
    select(Object.keys(st().build.instances));
    expect(await run('parts.cut', { partId: pid, axis: 'z', offset: h * 3 })).toBe(false);
    expect(st().error).toMatch(/does not cross/);
    // keep only one side: the part keeps its name and its copies, only the bottom piece remains
    select(Object.keys(st().build.instances));
    expect(await run('parts.cut', { partId: pid, axis: 'z', offset: h / 2, keep: 'below' })).toBe(true);
    const kept = Object.values(st().build.parts);
    expect(kept.map((p) => p.name)).toEqual(['Test box']);
    expect(meshes.info(kept[0].meshId)!.bounds.max[2]).toBeCloseTo(h / 2, 3);
    // keeping the top drops it to where the copy stood
    undo();
    select(Object.keys(st().build.instances));
    expect(await run('parts.cut', { partId: pid, axis: 'z', offset: h / 2, keep: 'above' })).toBe(true);
    for (const b of boxes('Test box')) expect(b.min[2]).toBeCloseTo(0, 4);
    undo();
    select(Object.keys(st().build.instances));
    expect(await run('parts.cut', { partId: pid, axis: 'z', offset: h / 2, keep: 'below' })).toBe(true);
    expect(Object.keys(st().build.instances)).toHaveLength(2);
    expect(st().historyLabels.at(-1)!.label).toMatch(/keep bottom$/);
  });
});
