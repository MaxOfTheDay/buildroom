import { describe, expect, it } from 'vitest';
import '../src/core/commands';
import { setInspection, setMinWall, getInspection, issuesStore } from '../src/core/issues/store';
import { onThicknessChunk, thinTriangles, rethreshold } from '../src/core/issues/thickness';
import { scene, undo } from '../src/core/model/store';
import type { MeshInspection } from '../src/core/model/types';

const inspection = (meshId: string, values: number[], minWall: number): MeshInspection => ({
  meshId, edgeProblemTriangles: new Uint32Array(0), flipped: new Uint32Array(0), boundaryEdges: 0, nonManifoldEdges: 0, holes: 0, shells: 1, flippedShells: 0,
  thickness: { minWall, perTriangle: Float32Array.from(values), done: 1, thin: Uint32Array.from(thinTriangles(Float32Array.from(values), minWall)) },
} as unknown as MeshInspection);

describe('minimum wall change', () => {
  it('re-thresholds measured values without measuring again, and repaints the heatmaps', () => {
    // not in the build and not a worker mesh: any re-measure would have to go through the worker, which does not exist here
    setInspection(inspection('local_a', [0.5, 1.2, Infinity, 0.9, NaN], 0.8));
    expect(Array.from(getInspection('local_a')!.thickness!.thin)).toEqual([0]);
    const painted: [string, number, number][] = [];
    const off = onThicknessChunk((id, from, values, minWall) => painted.push([id, from, values.length + minWall]));
    rethreshold(['local_a'], 1);
    off();
    const t = getInspection('local_a')!.thickness!;
    expect(t.minWall).toBe(1);
    expect(Array.from(t.thin)).toEqual([0, 3]);
    expect(t.done).toBe(1);
    expect(painted).toEqual([['local_a', 0, 5 + 1]]);
    expect(issuesStore.getState().measuring).toBe(0);
  });

  it('is build data: one undoable command', async () => {
    setMinWall(1.3);
    await new Promise((r) => setTimeout(r, 0));
    expect(scene.getState().build.settings.minWall).toBe(1.3);
    expect(scene.getState().historyLabels.at(-1)?.label).toBe('Minimum wall 0.8 mm → 1.3 mm');
    undo();
    expect(scene.getState().build.settings.minWall).toBe(0.8);
  });
});
