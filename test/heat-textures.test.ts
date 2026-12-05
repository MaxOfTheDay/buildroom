import { describe, expect, it } from 'vitest';
import { positionTexels, indexTexels, encodeHeat, valueTexels, rowsFor, HEAT_UNKNOWN, HEAT_FAR } from '../src/geometry/heat-textures';
import { boxMesh } from '../src/geometry/client';

describe('heatmap textures (vertex pulling)', () => {
  const box = boxMesh(10, 20, 30);
  const W = 8;

  it('a corner texel names the vertex whose texel holds that position', () => {
    const pos = positionTexels(box.positions, W), idx = indexTexels(box.indices, W);
    expect(pos.length % (W * 4)).toBe(0);
    expect(idx.length % W).toBe(0);
    for (let t = 0; t < box.indices.length / 3; t++) for (let c = 0; c < 3; c++) {
      const v = idx[t * 3 + c];                       // what the shader reads at vertex 3t + c
      expect(v).toBe(box.indices[t * 3 + c]);
      expect([pos[v * 4], pos[v * 4 + 1], pos[v * 4 + 2]]).toEqual(Array.from(box.positions.subarray(v * 3, v * 3 + 3)));
    }
  });

  it('pads to whole rows and encodes unknown and open values the shader can test', () => {
    expect(rowsFor(0, W)).toBe(1);
    expect(rowsFor(9, W)).toBe(2);
    const v = valueTexels(12, W);
    expect(v.length).toBe(16);
    expect(v[15]).toBe(HEAT_UNKNOWN);
    encodeHeat([1.5, NaN, Infinity], v, 10);
    expect(Array.from(v.subarray(10, 13))).toEqual([1.5, HEAT_UNKNOWN, HEAT_FAR]);
  });
});
