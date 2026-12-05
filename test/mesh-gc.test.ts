import { describe, expect, it, beforeEach } from 'vitest';
import '../src/core/commands';
import { scene, run, undo, select, resetScene } from '../src/core/model/store';
import { setScaler } from '../src/core/commands/ops/scale';
import { startPreview, cancelPreview } from '../src/core/commands/preview';
import { collectMeshes, liveMeshIds } from '../src/core/model/mesh-gc';
import { meshes } from '../src/geometry/client';
import { setInspection, inBuild, getInspection } from '../src/core/issues/store';
import type { MeshInspection } from '../src/core/model/types';

let seq = 0;
const inspection = (meshId: string): MeshInspection => ({ meshId, triangles: 12, openEdges: 0, holes: 0, nonManifoldEdges: 0, flippedTriangles: 0, degenerateTriangles: 0, shells: 1, volume: 1, edgeProblemTriangles: new Uint32Array(), flipped: new Uint32Array() });
setScaler(async (meshId, f) => {
  const b = meshes.buffers(meshId)!;
  const p = b.positions.slice();
  for (let k = 0; k < p.length; k += 3) { p[k] *= f[0]; p[k + 1] *= f[1]; p[k + 2] *= f[2]; }
  const id = `mesh_gc_${seq++}`;
  meshes.add(id, p, [b.lods[0]]);
  setInspection(inspection(id));
  return { meshId: id };
});
beforeEach(() => { resetScene(); collectMeshes(); });
const st = () => scene.getState();

describe('mesh lifetime', () => {
  it('frees preview meshes that were never applied, keeps what undo and redo need', async () => {
    await run('debug.addTestBox', { at: [0, 0, 0] });
    const pid = Object.keys(st().build.parts)[0];
    const original = st().build.parts[pid].meshId;
    select(Object.keys(st().build.instances));
    // three preview values, as when the user types in the scale field
    for (const f of [1.1, 1.2, 1.3]) await startPreview('parts.scale', { partIds: [pid], factors: [f, f, f] });
    expect(collectMeshes()).toBe(0); // a preview is on screen: nothing is freed
    cancelPreview();
    const previews = meshes.ids().filter((id) => id.startsWith('mesh_gc_'));
    expect(previews).toHaveLength(3);
    expect(previews.some((id) => inBuild(id))).toBe(false);
    expect(collectMeshes()).toBe(3);
    expect(meshes.ids()).toEqual([original]);
    expect(previews.every((id) => !getInspection(id))).toBe(true);

    // applied: the new mesh is in the build, the old one in the history (undo brings it back)
    await run('parts.scale', { partIds: [pid], factors: [2, 2, 2] });
    const scaled = st().build.parts[pid].meshId;
    expect(collectMeshes()).toBe(0);
    expect(liveMeshIds()).toEqual(new Set([original, scaled]));
    undo();
    expect(collectMeshes()).toBe(0); // redo can bring the scaled mesh back
    // a new command drops the redo branch: the scaled mesh can never come back
    await run('parts.setQuantity', { partId: pid, quantity: 2 });
    expect(collectMeshes()).toBe(1);
    expect(meshes.info(scaled)).toBeUndefined();
    expect(meshes.info(original)).toBeDefined();
  });
});
