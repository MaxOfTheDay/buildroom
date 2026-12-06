/**
 * Many background results at once (150 files dropped together) publish as a few store updates, not one each:
 * one update per result made React re-render every subscriber per result ("Maximum update depth exceeded").
 * The running counts drop in the same update that shows the results, so "nothing running" means "issues current".
 */
import { describe, expect, it, vi } from 'vitest';

let release = () => {};
const gate = new Promise<void>((r) => { release = r; });
vi.mock('../src/geometry/client', async (orig) => {
  const real = await orig<typeof import('../src/geometry/client')>();
  const stub = {
    // every inspection finishes at the same moment, like a burst of worker replies
    inspect: async (id: string) => { await gate; return { meshId: id, edgeProblemTriangles: new Uint32Array(0), flipped: new Uint32Array(0), boundaryEdges: 0, nonManifoldEdges: 0, holes: 0, shells: 1, flippedShells: 0 }; },
    thicknessPooled: async (_id: string, _min: number, onChunk: (from: number, v: Float32Array) => void) => { onChunk(0, Float32Array.from([2, 2, 2, 2, 2, 2])); return true; },
    checkPlacement: async () => ({ pairs: [], checkedPairs: 0, ms: 0 }),
    crossSections: async () => ({ step: 1, areas: new Float32Array(1) }),
  };
  return { ...real, geometryWorker: () => stub };
});

const { meshes, boxMesh } = await import('../src/geometry/client');
const { scene } = await import('../src/core/model/store');
const { startIssues, getInspection, issuesStore } = await import('../src/core/issues/store');
const { translation } = await import('../src/core/model/build');
const until = async (ok: () => boolean, ms = 5000) => { const t = Date.now(); while (!ok()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };

describe('a burst of background results', () => {
  it('publishes in a few updates, counts dropping with the results', async () => {
    startIssues();
    const N = 150;
    const b = structuredClone(scene.getState().build);
    for (let k = 0; k < N; k++) {
      const id = `mesh_w_burst${k}`;
      meshes.addMesh(id, { ...boxMesh(10, 10, 10), indices: new Uint32Array(18) });
      b.parts[`p${k}`] = { id: `p${k}`, name: id, source: { fileName: id, format: 'stl' }, unitsDetected: 'mm', meshId: id, quantity: 1 };
      b.instances[`i${k}`] = { id: `i${k}`, partId: `p${k}`, transform: translation([(k % 15) * 12, Math.floor(k / 15) * 12, 0]), locked: false };
    }
    scene.setState({ build: b });
    expect(issuesStore.getState().pending).toBe(N); // counted at once: the release gate never sees a gap
    let updates = 0;
    const early: number[] = [];
    const off = issuesStore.subscribe((s) => {
      updates++;
      // nothing running must mean every result is in the published issues
      if (s.pending === 0 && s.measuring === 0) for (let k = 0; k < N; k++) if (!getInspection(`mesh_w_burst${k}`)?.thickness) early.push(k);
    });
    release();
    await until(() => { const s = issuesStore.getState(); return s.pending === 0 && s.measuring === 0; });
    off();
    expect(early).toEqual([]);
    expect(updates).toBeLessThan(20); // one per result before: 150 inspections + 150 wall runs, each start and end
  });
});
