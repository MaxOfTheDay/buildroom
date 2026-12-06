/** Damaged files: corners that are not numbers, and vertices no triangle uses, never reach the part. */
import { describe, expect, it } from 'vitest';
import { importBuffer } from '../src/io/import';

const C = [[0, 0, 0], [10, 0, 0], [10, 10, 0], [0, 10, 0], [0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]];
const F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
function stl(tris: number[][][]): ArrayBuffer {
  const buf = new ArrayBuffer(84 + tris.length * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, tris.length, true);
  tris.forEach((t, k) => t.forEach((v, j) => v.forEach((x, a) => dv.setFloat32(84 + k * 50 + 12 + j * 12 + a * 4, x, true))));
  return buf;
}
const cube = () => F.map((f) => f.map((i) => C[i]));

describe('import of damaged coordinates', () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    it(`drops triangles with a ${bad} corner and keeps the part's real size`, () => {
      // the bad triangle comes first, so its corner would be welded with the cube's real corner at the origin
      const r = importBuffer(stl([[[bad, 0, 0], [0, 0, 0], [5, 5, 5]], ...cube()]), 'bad.stl');
      const { bounds: b, analysis } = r.parts[0];
      expect([...b.min, ...b.max].every(Number.isFinite)).toBe(true);
      expect(b.max[0] - b.min[0]).toBeCloseTo(10, 4);
      expect(b.max[2] - b.min[2]).toBeCloseTo(10, 4);
      expect(analysis.watertight).toBe(true);
      expect(r.warnings.join(' ')).toMatch(/removed 1 triangle with invalid coordinates/);
    });
  }
  it('fails plainly when no triangle is left', () => {
    expect(() => importBuffer(stl([[[NaN, 0, 0], [1, 0, 0], [0, 1, 0]]]), 'nan.stl')).toThrow(/No triangles found/);
  });
  it('ignores vertices no triangle uses when sizing and centring the part', () => {
    const obj = `${C.map((v) => `v ${v.join(' ')}`).join('\n')}\nv 500 500 -200\n${F.map((f) => `f ${f.map((i) => i + 1).join(' ')}`).join('\n')}\n`;
    const r = importBuffer(new TextEncoder().encode(obj).buffer as ArrayBuffer, 'stray.obj');
    const { bounds: b } = r.parts[0];
    expect(b.max[0] - b.min[0]).toBeCloseTo(10, 4);
    expect(b.max[2]).toBeCloseTo(10, 4);
  });
});
