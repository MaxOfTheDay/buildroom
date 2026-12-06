import { describe, expect, it } from 'vitest';
import { sectionFaces, sliceLoops } from '../src/geometry/section-faces';
import type { Mesh } from '../src/geometry/mesh';

function box(min: number[], max: number[], flip = false) {
  const [a, c, e] = min, [b, d, f] = max;
  const positions = [a, c, e, b, c, e, b, d, e, a, d, e, a, c, f, b, c, f, b, d, f, a, d, f];
  let idx = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  if (flip) idx = idx.map((_, i) => idx[i - (i % 3) + [0, 2, 1][i % 3]]);
  return { positions, idx };
}
const merge = (...bs: { positions: number[]; idx: number[] }[]): Mesh => {
  let n = 0; const positions: number[] = [], idx: number[] = [];
  for (const b of bs) { positions.push(...b.positions); idx.push(...b.idx.map((i) => i + n)); n += b.positions.length / 3; }
  return { positions: new Float32Array(positions), indices: new Uint32Array(idx) };
};
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** Total area of world triangles. */
function area(t: Float32Array) {
  let s = 0;
  for (let i = 0; i < t.length; i += 9) {
    const ux = t[i + 3] - t[i], uy = t[i + 4] - t[i + 1], uz = t[i + 5] - t[i + 2];
    const vx = t[i + 6] - t[i], vy = t[i + 7] - t[i + 1], vz = t[i + 8] - t[i + 2];
    s += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return s;
}
const zUp = (z: number) => ({ n: [0, 0, -1] as [number, number, number], c: z });

describe('section faces', () => {
  it('fill a box cut across Z with its full outline', () => {
    const m = merge(box([0, 0, 0], [10, 20, 5]));
    const [f] = sectionFaces([{ meshId: 'a', matrix: I }], [zUp(2)], () => m);
    expect(area(f.triangles)).toBeCloseTo(200, 3);
    expect(f.open).toBe(0);
    for (let i = 2; i < f.triangles.length; i += 3) expect(f.triangles[i]).toBeCloseTo(2, 5);
  });

  it('leave the hole of a hollow box open', () => {
    // a 10 mm box with a 6 mm cavity (the cavity's faces turned inwards)
    const m = merge(box([0, 0, 0], [10, 10, 10]), box([2, 2, 2], [8, 8, 8], true));
    const [f] = sectionFaces([{ meshId: 'a', matrix: I }], [zUp(5)], () => m);
    expect(area(f.triangles)).toBeCloseTo(100 - 36, 3);
  });

  it('nest by containment, not by winding: an inside-out part still fills', () => {
    const m = merge(box([0, 0, 0], [10, 10, 10], true));
    const [f] = sectionFaces([{ meshId: 'a', matrix: I }], [zUp(5)], () => m);
    expect(area(f.triangles)).toBeCloseTo(100, 3);
  });

  it('follow each copy: moved, turned and scaled', () => {
    const m = merge(box([-5, -5, 0], [5, 5, 10]));
    // copy 2: turned 90° about X (its Y now runs along Z), scaled 2× and lifted 3 mm
    const turned = [2, 0, 0, 0, 0, 0, 2, 0, 0, -2, 0, 0, 50, 0, 3, 1];
    const [f] = sectionFaces([{ meshId: 'a', matrix: I }, { meshId: 'a', matrix: turned }], [zUp(5)], () => m);
    // copy 1: 10 × 10; copy 2 at z = 5 lies in its own y = −1: a 20 × 20 section of the 20 × 20 × 20 box
    expect(area(f.triangles)).toBeCloseTo(100 + 400, 2);
  });

  it('skip copies the plane misses and drop outlines that do not close', () => {
    const m = merge(box([0, 0, 0], [10, 10, 10]));
    const [miss] = sectionFaces([{ meshId: 'a', matrix: I }], [zUp(20)], () => m);
    expect(miss.triangles.length).toBe(0);
    const open: Mesh = { positions: m.positions, indices: m.indices.slice(0, m.indices.length - 6) }; // one side face gone
    const r = sliceLoops(open, [0, 0, 1], -5);
    expect(r.loops.length).toBe(0);
    expect(r.open).toBe(1);
  });

  it('handle a plane through a ring of vertices', () => {
    const m = merge(box([0, 0, 0], [10, 10, 5]), box([0, 0, 5], [10, 10, 10]));
    const [f] = sectionFaces([{ meshId: 'a', matrix: I }], [zUp(5)], () => m);
    // two stacked boxes share the plane z = 5: the upper box's bottom face counts as in front, the lower box's
    // top as well, so both outlines sit on the plane; at least the 10 × 10 is filled
    expect(area(f.triangles)).toBeGreaterThanOrEqual(100 - 1e-3);
  });
});
