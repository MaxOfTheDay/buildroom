import { describe, expect, it, beforeEach } from 'vitest';
import { scene, run, resetScene } from '../src/core/model/store';
import '../src/core/commands';
import { setNestRunner } from '../src/core/commands/ops/nest';
import { autoNest, bakeLinear } from '../src/nesting/auto-nest';
import { clearPlacementCache } from '../src/geometry/placement';
import { meshes } from '../src/geometry/client';
import { transformMesh, type Mesh } from '../src/geometry/mesh';
import { instanceBounds } from '../src/core/model/bounds';
import { emptyBuild, translation } from '../src/core/model/build';
import { getMachine, keepOutHits } from '../src/machines';
import { polymerPbf } from '../src/tech/polymer-pbf';
import { keepOutIssues } from '../src/core/issues/keep-out';
import { placementIssues } from '../src/core/issues/placement';
import { getCommand } from '../src/core/commands/registry';
import { context } from '../src/core/model/store';
import type { Box } from '../src/core/model/bounds';
import type { MeshInfo } from '../src/core/model/types';

const meshOf = (id: string): Mesh => { const b = meshes.buffers(id)!; return { positions: b.positions, indices: b.lods[0] }; };
setNestRunner(async (req, onImprove) => autoNest(
  req.groups.map((g) => ({ key: g.meshId, mesh: bakeLinear(meshOf(g.meshId), g.linear), linear: g.linear, instanceIds: g.instanceIds, volume: g.volume })),
  req.fixed.map((f) => transformMesh(meshOf(f.meshId), f.matrix)),
  { ...req.options, timeBudgetMs: 2000 }, onImprove));
beforeEach(() => { resetScene(); clearPlacementCache(); });
const st = () => scene.getState();
const info: MeshInfo = { id: 'm', triangles: 12, bounds: { min: [-10, -10, 0], max: [10, 10, 20] }, lodTriangles: [12] };

describe('copy scale in metrics', () => {
  it('counts a copy scaled on its own with its scaled volume', () => {
    const b = emptyBuild('generic-sls', 'polymer-pbf');
    b.machineOverrides.buildVolume = { x: 200, y: 200, z: 100 };
    b.parts.p = { id: 'p', name: 'x', source: { fileName: 'x', format: 'stl' }, unitsDetected: 'mm', meshId: 'm', quantity: 2, analysis: { triangles: 12, volume: 8000, watertight: true, shells: 1, openEdges: 0, flippedTriangles: 0 } };
    b.instances.a = { id: 'a', partId: 'p', transform: translation([0, 0, 0]), locked: false };
    const t = translation([50, 0, 0]); t[0] = 2; // twice as wide
    b.instances.b = { id: 'b', partId: 'p', transform: t, locked: false };
    const metrics = Object.fromEntries(polymerPbf.metrics(b, getMachine('generic-sls'), { info: () => info }).map((x) => [x.id, x.value]));
    expect(metrics.volume).toBeCloseTo((8000 + 16000) / 1000, 6);
  });
});

describe('placement issues take the fix and reason from the technology', () => {
  it('names the module command and its reason', async () => {
    await run('machine.select', { machineId: 'generic-sls' });
    await run('debug.addTestBox', { at: [0, 0, 0] });
    await run('debug.addTestBox', { at: [5, 0, 0] });
    const [a, b] = Object.keys(st().build.instances);
    const issues = placementIssues(st().build, [{ a, b, kind: 'collision', distance: 0, point: [0, 0, 0] }, { a, b, kind: 'spacing', distance: 1, point: [0, 0, 0] }], 3);
    expect(issues.map((i) => i.fixCommandId)).toEqual(['build.autoNest', 'build.autoNest']);
    expect(issues[0].message).toMatch(/run auto-nest\.$/);
    expect(issues[1].message).toMatch(/Parts this close can fuse\.$/);
    const metal = { ...st().build, technology: 'metal-pbf' as const };
    const m = placementIssues(metal, [{ a, b, kind: 'spacing', distance: 1, point: [0, 0, 0] }], 3);
    expect(m[0].fixCommandId).toBeUndefined();
    expect(m[0].message).not.toMatch(/fuse/);
  });

  it('offers 3D auto-nest only to technologies that place in the volume', async () => {
    await run('machine.select', { machineId: 'generic-sls' });
    await run('machine.setBuildVolume', { x: 200, y: 200, z: 200 });
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const cmd = getCommand('build.autoNest')!;
    expect(cmd.isAvailable(context())).toBe(true);
    scene.setState({ build: { ...st().build, technology: 'metal-pbf' } });
    expect(cmd.isAvailable(context())).toBe(false);
  });
});

describe('machine keep-out zones', () => {
  const zone: Box = { min: [-100, -100, 0], max: [0, 100, 200] }; // the left half of a 200 mm plate

  it('finds boxes that touch a zone, not ones beside it', () => {
    const m = { ...getMachine('generic-sls'), keepOut: [zone] };
    expect(keepOutHits({ min: [-10, 0, 0], max: [10, 10, 10] }, m)).toHaveLength(1);
    expect(keepOutHits({ min: [0, 0, 0], max: [10, 10, 10] }, m)).toHaveLength(0);
  });

  it('flags copies in a zone, and auto-nest packs around it', async () => {
    await run('machine.select', { machineId: 'generic-sls' });
    await run('machine.setBuildVolume', { x: 200, y: 200, z: 200 });
    scene.setState({ machine: { ...st().machine, keepOut: [zone] } });
    await run('debug.addTestBox', { at: [-50, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    await run('parts.setQuantity', { partId: pid, quantity: 12 });
    const before = keepOutIssues(st().build, st().machine, (id) => meshes.info(id), 'build.autoNest');
    expect(before.length).toBeGreaterThan(0);
    expect(before[0]).toMatchObject({ kind: 'keep-out', severity: 'error', fixCommandId: 'build.autoNest' });
    expect(await run('build.autoNest')).toBe(true);
    for (const i of Object.values(st().build.instances)) {
      const b = instanceBounds(meshes.info(st().build.parts[i.partId].meshId), i.transform)!;
      expect(b.min[0]).toBeGreaterThanOrEqual(-1e-3);
    }
    expect(keepOutIssues(st().build, st().machine, (id) => meshes.info(id))).toEqual([]);
  });
});
