/**
 * The background queues that feed the issues tray, with a stub geometry worker: inspection then wall
 * thickness for meshes in the build only, and the overlap check debounced to one run per burst of edits.
 */
import { describe, expect, it, vi } from 'vitest';

const calls = { inspect: [] as string[], thickness: [] as string[], placement: 0, sections: 0 };
vi.mock('../src/geometry/client', async (orig) => {
  const real = await orig<typeof import('../src/geometry/client')>();
  const stub = {
    inspect: async (id: string) => { calls.inspect.push(id); return { meshId: id, edgeProblemTriangles: new Uint32Array(0), flipped: new Uint32Array(0), boundaryEdges: 0, nonManifoldEdges: 0, holes: 0, shells: 1, flippedShells: 0 }; },
    thicknessPooled: async (id: string, _min: number, onChunk: (from: number, v: Float32Array) => void) => {
      calls.thickness.push(id);
      onChunk(0, Float32Array.from([0.5, 1, 2]));
      // a pool worker's chunks travel on their own channel: the last one can land after the "done" reply
      if (id.includes('late')) setTimeout(() => onChunk(3, Float32Array.from([3, 0.2, 9])), 30);
      else onChunk(3, Float32Array.from([3, 0.2, 9]));
      return true;
    },
    checkPlacement: async () => { calls.placement++; return { pairs: [], checkedPairs: 0, ms: 0 }; },
    crossSections: async () => { calls.sections++; return { step: 1, areas: new Float32Array(1) }; },
  };
  return { ...real, geometryWorker: () => stub };
});

const { meshes, boxMesh } = await import('../src/geometry/client');
const { scene } = await import('../src/core/model/store');
const { startIssues, getInspection, issuesStore, setInspection } = await import('../src/core/issues/store');
const { translation } = await import('../src/core/model/build');
const until = async (ok: () => boolean, ms = 2000) => { const t = Date.now(); while (!ok()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };

function put(ids: string[]) {
  const b = structuredClone(scene.getState().build);
  for (const [k, id] of ids.entries()) {
    if (!meshes.info(id)) meshes.addMesh(id, { ...boxMesh(10, 10, 10), indices: new Uint32Array(18) }); // 6 triangles
    b.parts[`p${k}`] = { id: `p${k}`, name: id, source: { fileName: id, format: 'stl' }, unitsDetected: 'mm', meshId: id, quantity: 1 };
    b.instances[`i${k}`] = { id: `i${k}`, partId: `p${k}`, transform: translation([k * 30, 0, 0]), locked: false };
  }
  scene.setState({ build: b });
}

describe('issue queues', () => {
  it('inspects, then measures walls of meshes in the build, streaming chunks into one result', async () => {
    startIssues();
    put(['mesh_w_a']);
    await until(() => getInspection('mesh_w_a')?.thickness?.done === 1);
    const t = getInspection('mesh_w_a')!.thickness!;
    expect(Array.from(t.thin)).toEqual([0, 4]); // below the 0.8 mm default
    expect(calls.inspect).toEqual(['mesh_w_a']);
    expect(calls.thickness).toEqual(['mesh_w_a']);
    await until(() => issuesStore.getState().measuring === 0 && issuesStore.getState().pending === 0);
    expect(issuesStore.getState().issues.some((i) => i.kind === 'thin-wall' && i.partId === 'p0')).toBe(true);
  });

  it('keeps the chunks that arrive after the worker said it was done', async () => {
    put(['mesh_w_late']);
    await until(() => issuesStore.getState().measuring === 0 && getInspection('mesh_w_late')?.thickness !== undefined && calls.thickness.includes('mesh_w_late'));
    await until(() => issuesStore.getState().measuring === 0);
    const t = getInspection('mesh_w_late')!.thickness!;
    expect(t.done).toBe(1);
    expect(Array.from(t.thin)).toEqual([0, 4]);
    expect(t.min).toBeCloseTo(0.2);
    const thin = issuesStore.getState().issues.find((i) => i.kind === 'thin-wall' && i.partId === 'p0');
    expect(thin?.message).not.toContain('still measuring');
  });

  it('does not measure a preview mesh that is not in the build', async () => {
    meshes.addMesh('mesh_w_preview', { ...boxMesh(5, 5, 5), indices: new Uint32Array(9) });
    setInspection({ meshId: 'mesh_w_preview', edgeProblemTriangles: new Uint32Array(0), flipped: new Uint32Array(0) } as never);
    await new Promise((r) => setTimeout(r, 50));
    expect(calls.thickness).not.toContain('mesh_w_preview');
  });

  it('runs the overlap check once per burst of edits', async () => {
    await until(() => !issuesStore.getState().checkingPlacement);
    const before = calls.placement;
    put(['mesh_w_a', 'mesh_w_b']);
    put(['mesh_w_a', 'mesh_w_b', 'mesh_w_c']);
    put(['mesh_w_a', 'mesh_w_b']);
    expect(issuesStore.getState().checkingPlacement).toBe(true);
    await until(() => !issuesStore.getState().checkingPlacement);
    expect(calls.placement - before).toBe(1);
  });
});
