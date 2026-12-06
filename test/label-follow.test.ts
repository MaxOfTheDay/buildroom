import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, select, resetScene } from '../src/core/model/store';
import { setScaler } from '../src/core/commands/ops/scale';
import { setCutter } from '../src/core/commands/ops/cut';
import { meshes } from '../src/geometry/client';
import { cutMesh } from '../src/geometry/cut';
import { bounds } from '../src/geometry/mesh';
import type { InstanceLabel, Vec3 } from '../src/core/model/types';

let seq = 0;
setScaler(async (meshId, f) => {
  const b = meshes.buffers(meshId)!;
  const p = b.positions.slice();
  for (let k = 0; k < p.length; k += 3) { p[k] *= f[0]; p[k + 1] *= f[1]; p[k + 2] *= f[2]; }
  const id = `mesh_lf_${seq++}`;
  meshes.add(id, p, [b.lods[0]]);
  return { meshId: id };
});
setCutter(async (meshId, axis, offset) => {
  const b = meshes.buffers(meshId)!;
  const r = await cutMesh({ positions: b.positions, indices: b.lods[0] }, axis, offset);
  const pieces = (['below', 'above'] as const).filter((s) => r[s]).map((side) => {
    const m = r[side]!, bb = bounds(m), o: Vec3 = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, bb.min[2]];
    const id = `mesh_lf_${seq++}`; meshes.addMesh(id, { positions: m.positions.map((v, k) => v - o[k % 3]), indices: m.indices }); return { side, meshId: id, offset: o };
  });
  return { pieces };
});
beforeEach(resetScene);
const st = () => scene.getState();
const label = (text: string, point: Vec3, normal: Vec3): InstanceLabel => ({ text, placement: { point, normal, height: 4, depth: 0.5 } });
const world = (t: ArrayLike<number>, p: Vec3) => [0, 1, 2].map((r) => t[r] * p[0] + t[4 + r] * p[1] + t[8 + r] * p[2] + t[12 + r]);

async function labelledBox() {
  await run('debug.addTestBox', { at: [0, 0, 0] });
  const pid = Object.keys(st().build.parts)[0];
  const b = meshes.info(st().build.parts[pid].meshId)!.bounds;
  const iid = Object.keys(st().build.instances)[0];
  const top = label('TOP', [0, 0, b.max[2]], [0, 0, 1]);
  const side = label('SIDE', [b.max[0], 0, b.max[2] * 0.25], [1, 0, 0]);
  const build = st().build;
  scene.setState({ build: { ...build, instances: { ...build.instances, [iid]: { ...build.instances[iid], labels: [top, side] } } } });
  select([iid]);
  return { pid, iid, b };
}

describe('labels follow geometry changes', () => {
  it('Scale part moves every label with the surface, undo puts it back', async () => {
    const { pid, iid, b } = await labelledBox();
    expect(await run('parts.scale', { partIds: [pid], factors: [2, 1, 3] })).toBe(true);
    const [top, side] = st().build.instances[iid].labels!;
    expect(top.placement.point[2]).toBeCloseTo(b.max[2] * 3, 4);
    expect(side.placement.point[0]).toBeCloseTo(b.max[0] * 2, 4);
    expect(side.placement.point[2]).toBeCloseTo(b.max[2] * 0.75, 4);
    expect(side.placement.normal).toEqual([1, 0, 0]);
    expect(top.placement.height).toBe(4); // text size is the user's, not the part's
    undo();
    expect(st().build.instances[iid].labels![0].placement.point[2]).toBeCloseTo(b.max[2], 4);
  });

  it('File units rescale the labels too', async () => {
    const { pid, iid, b } = await labelledBox();
    const build = st().build;
    scene.setState({ build: { ...build, parts: { ...build.parts, [pid]: { ...build.parts[pid], unitsDetected: 'unknown' } } } });
    expect(await run('parts.setUnits', { partIds: [pid], units: 'cm' })).toBe(true);
    expect(st().build.instances[iid].labels![0].placement.point[2]).toBeCloseTo(b.max[2] * 10, 3);
  });

  it('Cut hands each label to the piece it sits on, at the same place in the build', async () => {
    const { pid, iid, b } = await labelledBox();
    const t0 = st().build.instances[iid].transform;
    const before = st().build.instances[iid].labels!.map((l) => world(t0, l.placement.point));
    expect(await run('parts.cut', { partId: pid, axis: 'z', offset: b.max[2] / 2, keep: 'below' })).toBe(true);
    let copies = Object.values(st().build.instances);
    expect(copies).toHaveLength(1);
    expect(copies[0].labels!.map((l) => l.text)).toEqual(['SIDE']);
    undo();
    select([iid]);
    expect(await run('parts.cut', { partId: pid, axis: 'z', offset: b.max[2] / 2 })).toBe(true);
    copies = Object.values(st().build.instances);
    const top = copies.find((c) => c.labels?.[0]?.text === 'TOP')!, bottom = copies.find((c) => c.labels?.[0]?.text === 'SIDE')!;
    expect(top.labels).toHaveLength(1);
    expect(bottom.labels).toHaveLength(1);
    // the bottom piece stays put, so its label is exactly where it was; the top piece moved beside it, its label on its top face
    world(bottom.transform, bottom.labels![0].placement.point).forEach((v, k) => expect(v).toBeCloseTo(before[1][k], 4));
    const topMesh = meshes.info(st().build.parts[top.partId].meshId)!.bounds;
    expect(top.labels![0].placement.point[2]).toBeCloseTo(topMesh.max[2], 4);
  });
});
