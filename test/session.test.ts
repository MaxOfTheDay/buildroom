import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, select, resetScene, loadBuild, onNewSession, sessionId } from '../src/core/model/store';
import { emptyBuild } from '../src/core/model/build';
import { setScaler } from '../src/core/commands/ops/scale';
import { startPreview, previewActive } from '../src/core/commands/preview';
import { meshes, boxMesh } from '../src/geometry/client';
import { forgetMesh, isWorkerMesh, newWorkerMeshId } from '../src/geometry/mesh-resources';
import { crossSections, crossSectionCacheSize, clearCrossSections } from '../src/geometry/cross-sections';
import { checkPlacement, placementCacheStats, clearPlacementCache } from '../src/geometry/placement';

let release: (() => void) | undefined;
let seq = 0;
let block = false;
setScaler(async (meshId) => {
  if (block) await new Promise<void>((r) => { release = r; });
  const b = meshes.buffers(meshId)!;
  const id = `mesh_sess_${seq++}`;
  meshes.add(id, b.positions.slice(), [b.lods[0]]);
  return { meshId: id };
});
beforeEach(() => { block = false; resetScene(); });
const st = () => scene.getState();
const tick = () => new Promise((r) => setTimeout(r, 5));
const fresh = () => { const b = emptyBuild(st().machine.id, st().machine.technology); return { ...b, name: 'Restored' }; };

describe('session lifecycle', () => {
  it('a new session starts with no history, selection or result, and a new id', async () => {
    await run('debug.addTestBox', { at: [0, 0, 0] });
    select(Object.keys(st().build.instances));
    const before = sessionId();
    await loadBuild(fresh());
    expect(sessionId()).toBe(before + 1);
    expect(st().build.name).toBe('Restored');
    expect(st()).toMatchObject({ selection: [], canUndo: false, canRedo: false, historyLabels: [], result: undefined });
  });

  it('waits behind a running command, so the command is not failed by the swap', async () => {
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    block = true;
    const scaling = run('parts.scale', { partIds: [pid], factors: [2, 2, 2] });
    await tick();
    const loading = loadBuild(fresh());
    expect(st().build.name).not.toBe('Restored');
    release!();
    expect(await scaling).toBe(true);
    await loading;
    expect(st().error).toBeUndefined();
    expect(st().build.name).toBe('Restored');
    expect(st().historyLabels).toEqual([]);
  });

  it('runs session listeners and drops an open preview of the old build', async () => {
    let calls = 0;
    const off = onNewSession(() => { calls++; });
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    select(Object.keys(st().build.instances));
    await startPreview('parts.scale', { partIds: [pid], factors: [2, 2, 2] });
    expect(previewActive()).toBe(true);
    await loadBuild(fresh());
    expect(calls).toBe(1);
    expect(previewActive()).toBe(false);
    expect(st().preview).toBeUndefined();
    off();
  });
});

describe('worker mesh resources', () => {
  it('names worker meshes in one place', () => {
    const id = newWorkerMeshId();
    expect(isWorkerMesh(id)).toBe(true);
    expect(isWorkerMesh('bench_1')).toBe(false);
    expect(newWorkerMeshId()).not.toBe(id);
  });

  it('forgetting a mesh drops its placement BVH, its copies and its cross-section profiles at once', () => {
    clearCrossSections(); clearPlacementCache();
    const store: Record<string, ReturnType<typeof boxMesh>> = { a: boxMesh(10, 10, 10), b: boxMesh(5, 5, 5) };
    const at = (x: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];
    const items = [{ id: 'i1', meshId: 'a', matrix: at(0) }, { id: 'i2', meshId: 'a', matrix: at(30) }, { id: 'i3', meshId: 'b', matrix: at(60) }];
    checkPlacement(items, 2, (id) => store[id]);
    crossSections(items, 1, (id) => store[id]);
    expect(placementCacheStats()).toEqual({ meshes: 2, copies: 3 });
    expect(crossSectionCacheSize()).toBe(2);
    forgetMesh('a');
    expect(placementCacheStats()).toEqual({ meshes: 1, copies: 1 });
    expect(crossSectionCacheSize()).toBe(1);
  });
});
