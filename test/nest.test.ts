import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, select, resetScene } from '../src/core/model/store';
import { setNestRunner } from '../src/core/commands/ops/nest';
import { autoNest, bakeLinear, type AutoNestResult } from '../src/nesting/auto-nest';
import { checkPlacement, clearPlacementCache } from '../src/geometry/placement';
import { meshes } from '../src/geometry/client';
import { transformMesh, type Mesh } from '../src/geometry/mesh';
import { instanceBounds } from '../src/core/model/bounds';

const meshOf = (id: string): Mesh => { const b = meshes.buffers(id)!; return { positions: b.positions, indices: b.lods[0] }; };
const improvements: AutoNestResult[] = [];
setNestRunner(async (req, onImprove) => autoNest(
  req.groups.map((g) => ({ key: g.meshId, mesh: bakeLinear(meshOf(g.meshId), g.linear), linear: g.linear, instanceIds: g.instanceIds, volume: g.volume })),
  req.fixed.map((f) => transformMesh(meshOf(f.meshId), f.matrix)),
  { ...req.options, timeBudgetMs: 2000 },
  (r) => { improvements.push(r); onImprove(r); },
));

beforeEach(() => { resetScene(); clearPlacementCache(); improvements.length = 0; });
const st = () => scene.getState();

async function batch(n: number, volume = { x: 200, y: 200, z: 200 }) {
  await run('machine.select', { machineId: 'generic-sls' });
  await run('machine.setBuildVolume', volume);
  await run('debug.addTestBox', { at: [0, 0, 0] });
  const pid = Object.keys(st().build.parts)[0];
  await run('parts.setQuantity', { partId: pid, quantity: n });
}
const items = () => Object.values(st().build.instances).map((i) => ({ id: i.id, meshId: st().build.parts[i.partId].meshId, matrix: Array.from(i.transform) }));
const getMesh = (id: string) => meshOf(id);

describe('auto-nest', () => {
  it('packs every copy inside the volume with no overlaps or spacing problems, undoable', async () => {
    await batch(40);
    expect(await run('build.autoNest')).toBe(true);
    const v = { min: [-100, -100, 0], max: [100, 100, 200] };
    for (const i of Object.values(st().build.instances)) {
      const b = instanceBounds(meshes.info(st().build.parts[i.partId].meshId)!, i.transform)!;
      for (let k = 0; k < 3; k++) { expect(b.min[k]).toBeGreaterThanOrEqual(v.min[k] - 1e-3); expect(b.max[k]).toBeLessThanOrEqual(v.max[k] + 1e-3); }
    }
    const r = checkPlacement(items(), 2.99, getMesh);
    expect(r.pairs).toEqual([]);
    expect(improvements.length).toBeGreaterThan(0);
    expect(improvements[0].unplaced).toEqual([]);
    undo();
    expect(st().historyLabels.at(-1)!.undone).toBe(true);
  });

  it('packs around locked copies and leaves them alone', async () => {
    await batch(12);
    const [first] = Object.keys(st().build.instances);
    const before = Array.from(st().build.instances[first].transform);
    select([first]);
    await run('instances.setLocked');
    await run('build.autoNest');
    expect(Array.from(st().build.instances[first].transform)).toEqual(before);
    expect(checkPlacement(items(), 2.99, getMesh).pairs).toEqual([]);
  });

  it('reports copies that do not fit and keeps them where they were', async () => {
    await batch(30, { x: 40, y: 40, z: 40 });
    await run('build.autoNest');
    const best = improvements.at(-1)!;
    expect(best.unplaced.length).toBeGreaterThan(0);
    expect(Object.keys(best.transforms).length + best.unplaced.length).toBe(30);
  });

  it('is unavailable without a known build volume', async () => {
    await run('machine.select', { machineId: 'generic-sls' });
    await run('debug.addTestBox', { at: [0, 0, 0] });
    expect(await run('build.autoNest')).toBe(false);
  });
});

describe('auto-nest on the fixture batch', () => {
  it('packs 8 fixture parts × 25 with no overlaps and every gap ≥ the spacing', async () => {
    const { readFileSync } = await import('node:fs');
    const { importBuffer } = await import('../src/io/import');
    const files = ['Knob', 'Bushing', 'Bracket_L_v3', 'Housing_top', 'Lever_arm', 'Duct_elbow', 'Clip_A', 'Cover_plate'];
    const byName: Record<string, Mesh> = {};
    const groups = files.map((f) => {
      const b = readFileSync(`test/fixtures/${f}.stl`);
      const p = importBuffer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, `${f}.stl`).parts[0];
      byName[f] = p.mesh;
      return { key: f, mesh: p.mesh, linear: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], instanceIds: Array.from({ length: 25 }, (_, k) => `${f}#${k}`), volume: p.analysis.volume };
    });
    const r = (await autoNest(groups, [], { volume: { x: 340, y: 340, z: 600 }, origin: [-170, -170], spacing: 3, wallMargin: 3, rotations: 'all', voxel: 3, timeBudgetMs: 1 }, () => {}))!;
    expect(r.unplaced).toEqual([]);
    const placed = Object.entries(r.transforms).map(([id, matrix]) => ({ id, meshId: id.split('#')[0], matrix }));
    expect(checkPlacement(placed, 3, (id) => byName[id]).pairs).toEqual([]);
  }, 60_000);
});

describe('auto-nest blocker (what the Place panel says)', () => {
  it('names the real reason: a locked build is not told it lacks a volume', async () => {
    const { autoNestBlocker } = await import('../src/core/commands/ops/nest');
    const { getMachine } = await import('../src/machines');
    const { emptyBuild } = await import('../src/core/model/build');
    const eos = getMachine('eos-p396');
    const build = emptyBuild(eos.id, eos.technology);
    expect(autoNestBlocker({ build, machine: eos })).toBe('nothing');
    const copy = { id: 'i1', partId: 'p1', transform: new Float32Array(16), locked: true };
    const locked = { ...build, instances: { i1: copy } };
    expect(autoNestBlocker({ build: locked, machine: eos })).toBe('locked');
    expect(autoNestBlocker({ build: { ...build, instances: { i1: { ...copy, locked: false } } }, machine: eos })).toBeNull();
    expect(autoNestBlocker({ build: locked, machine: getMachine('generic-sls') })).toBe('volume');
  });
});
