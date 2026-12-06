import { describe, expect, it } from 'vitest';
import { scaledInspection } from '../src/core/issues/scaled';
import type { MeshInspection } from '../src/core/model/types';

const src = (): MeshInspection => ({
  meshId: 'a', triangles: 4, openEdges: 2, holes: 1, nonManifoldEdges: 0, flippedTriangles: 1, degenerateTriangles: 0, shells: 1, volume: 1000,
  edgeProblemTriangles: Uint32Array.from([0, 1]), flipped: Uint32Array.from([3]),
  thickness: { minWall: 0.8, perTriangle: Float32Array.from([0.5, 1, Infinity, NaN]), done: 1, thin: Uint32Array.from([0]), min: 0.5 },
});

describe('scaled inspection', () => {
  it('keeps the topology, scales the volume and, for a uniform scale, the walls', () => {
    const r = scaledInspection(src(), 'b', [2, 2, 2], 0.8);
    expect(r.meshId).toBe('b');
    expect(r.volume).toBe(8000);
    expect([r.openEdges, r.holes, r.flippedTriangles, r.shells]).toEqual([2, 1, 1, 1]);
    expect(Array.from(r.edgeProblemTriangles)).toEqual([0, 1]);
    expect(Array.from(r.thickness!.perTriangle)).toEqual([1, 2, Infinity, NaN]);
    expect(Array.from(r.thickness!.thin)).toEqual([]); // 1 mm is above 0.8 mm now
    expect(r.thickness!.min).toBe(1);
  });
  it('measures walls again after a non-uniform scale or an unfinished run', () => {
    expect(scaledInspection(src(), 'b', [2, 1, 1], 0.8).thickness).toBeUndefined();
    const s = src(); s.thickness!.done = 0.5;
    expect(scaledInspection(s, 'b', [2, 2, 2], 0.8).thickness).toBeUndefined();
  });
});
