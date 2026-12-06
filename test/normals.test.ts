import { describe, expect, it } from 'vitest';
import { vertexNormals } from '../src/geometry/normals';

describe('vertexNormals', () => {
  it('points every corner of a unit cube outward along its diagonal', () => {
    const positions = new Float32Array([0,0,0, 1,0,0, 1,1,0, 0,1,0, 0,0,1, 1,0,1, 1,1,1, 0,1,1]);
    // outward-facing triangles
    const indices = new Uint32Array([0,2,1, 0,3,2, 4,5,6, 4,6,7, 0,1,5, 0,5,4, 1,2,6, 1,6,5, 2,3,7, 2,7,6, 3,0,4, 3,4,7]);
    const n = vertexNormals({ positions, indices });
    for (let v = 0; v < 8; v++) {
      const c = [positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]].map((x) => x - 0.5);
      const dot = c[0] * n[v * 3] + c[1] * n[v * 3 + 1] + c[2] * n[v * 3 + 2];
      expect(dot, `vertex ${v}`).toBeGreaterThan(0.5);
      expect(Math.hypot(n[v * 3], n[v * 3 + 1], n[v * 3 + 2])).toBeCloseTo(1, 5);
    }
  });

  it('keeps a thin slab\'s edges between its faces, whatever their sizes (angle weights)', () => {
    // 100 × 100 × 1 slab: with area weights the top face swamps the narrow sides and the corner normal points up
    const positions = new Float32Array([0,0,0, 100,0,0, 100,100,0, 0,100,0, 0,0,1, 100,0,1, 100,100,1, 0,100,1]);
    const indices = new Uint32Array([0,2,1, 0,3,2, 4,5,6, 4,6,7, 0,1,5, 0,5,4, 1,2,6, 1,6,5, 2,3,7, 2,7,6, 3,0,4, 3,4,7]);
    const n = vertexNormals({ positions, indices });
    const v = 6; // top corner (100, 100, 1)
    expect(n[v * 3 + 2]).toBeLessThan(0.7);
    expect(n[v * 3]).toBeGreaterThan(0.4);
  });
});
