/**
 * A check that cannot run is never a pass (review N1): a failing inspection, wall-thickness run or overlap check
 * shows as an issue, so Validate cannot turn green on a build nobody checked. The next edit runs it again.
 */
import { describe, expect, it, vi } from 'vitest';

const fail = { inspect: true, thickness: true, placement: true };
vi.mock('../src/geometry/client', async (orig) => {
  const real = await orig<typeof import('../src/geometry/client')>();
  const ok = (id: string) => ({ meshId: id, edgeProblemTriangles: new Uint32Array(0), flipped: new Uint32Array(0), boundaryEdges: 0, nonManifoldEdges: 0, holes: 0, shells: 1, flippedShells: 0 });
  const stub = {
    inspect: async (id: string) => { if (fail.inspect) throw new Error('worker crashed'); return ok(id); },
    thicknessPooled: async (_id: string, _min: number, onChunk: (from: number, v: Float32Array) => void) => {
      if (fail.thickness) throw new Error('pool lost');
      onChunk(0, Float32Array.from([5, 5, 5, 5, 5, 5]));
      return true;
    },
    checkPlacement: async () => { if (fail.placement) throw new Error('out of memory'); return { pairs: [], checkedPairs: 0, ms: 0 }; },
    crossSections: async () => ({ step: 1, areas: new Float32Array(1) }),
  };
  return { ...real, geometryWorker: () => stub, ensureInWorker: async () => {} };
});

const { meshes, boxMesh } = await import('../src/geometry/client');
const { scene } = await import('../src/core/model/store');
const { startIssues, issuesStore } = await import('../src/core/issues/store');
const { releaseStatus } = await import('../src/core/stages/release');
const { translation } = await import('../src/core/model/build');
const until = async (ok: () => boolean, ms = 3000) => { const t = Date.now(); while (!ok()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise((r) => setTimeout(r, 10)); } };
const idle = () => { const s = issuesStore.getState(); return s.pending === 0 && s.measuring === 0 && !s.checkingPlacement; };
const kinds = () => issuesStore.getState().issues.map((i) => i.kind).sort();

function put(n: number) {
  const b = structuredClone(scene.getState().build);
  for (let k = 0; k < n; k++) {
    const id = `mesh_w_f${k}`;
    if (!meshes.info(id)) meshes.addMesh(id, { ...boxMesh(10, 10, 10), indices: new Uint32Array(18) });
    b.parts[`p${k}`] = { id: `p${k}`, name: id, source: { fileName: id, format: 'stl' }, unitsDetected: 'mm', meshId: id, quantity: 1 };
    b.instances[`i${k}`] = { id: `i${k}`, partId: `p${k}`, transform: translation([k * 30, 0, 0]), locked: false };
  }
  scene.setState({ build: b });
}

describe('failed checks', () => {
  it('turn into issues that block release, and clear once a later run succeeds', async () => {
    startIssues();
    put(2);
    await until(() => idle() && kinds().includes('placement-check-failed') && kinds().includes('check-failed'));
    const s = scene.getState();
    const status = releaseStatus(s.build, s.machine, issuesStore.getState().issues, { inspecting: false, measuring: false, checkingPlacement: false });
    expect(status.ready).toBe(false);
    expect(status.checks.find((c) => c.id === 'mesh')!.state).toBe('error');
    expect(status.checks.find((c) => c.id === 'placement')!.state).toBe('error');

    // inspection works again but thickness still fails: a warning only, not a pass
    fail.inspect = false; fail.placement = false;
    put(2); // an edit retries
    await until(() => idle() && !kinds().includes('placement-check-failed') && issuesStore.getState().issues.some((i) => i.kind === 'check-failed' && i.severity === 'warning'));

    fail.thickness = false;
    put(2);
    await until(() => idle() && !kinds().includes('check-failed'));
    expect(kinds()).toEqual([]);
  });
});
