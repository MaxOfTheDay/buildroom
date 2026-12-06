import { describe, expect, it } from 'vitest';
import { contactRegion, hull2d } from '../src/geometry/contact';

/** Closed box from min to max, outward winding (as boxMesh in geometry/client.ts), offset by `base` vertices. */
function box(min: number[], max: number[], base = 0) {
  const [a, c, e] = min, [b, d, f] = max;
  const positions = [a, c, e, b, c, e, b, d, e, a, d, e, a, c, f, b, c, f, b, d, f, a, d, f];
  const idx = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7].map((i) => i + base);
  return { positions, idx };
}
const merge = (...bs: { positions: number[]; idx: number[] }[]) => {
  let n = 0; const positions: number[] = [], idx: number[] = [];
  for (const b of bs) { positions.push(...b.positions); idx.push(...b.idx.map((i) => i + n)); n += b.positions.length / 3; }
  return { positions: new Float32Array(positions), indices: new Uint32Array(idx) };
};

describe('contactRegion', () => {
  it('a box face goes down whole and stays put', () => {
    const m = merge(box([0, 0, 0], [10, 20, 5]));
    const c = contactRegion(m.positions, m.indices, [0, 0, 1]);
    expect(c.triangles.length).toBe(2);
    expect(c.area).toBeCloseTo(200);
    expect(c.footprint).toBeCloseTo(200);
    expect(c.stable).toBe(true);
    const side = contactRegion(m.positions, m.indices, [1, 0, 0]);
    expect(side.area).toBeCloseTo(100);
  });

  it('a recess facing the same way is not what touches: the outer face is', () => {
    // a block with a thinner block in front of it: the front faces of both face -y, only the nearer one touches
    const m = merge(box([0, 0, 0], [10, 10, 10]), box([3, -2, 3], [7, 0, 7]));
    const c = contactRegion(m.positions, m.indices, [0, -1, 0], 2 /* a front triangle of the big block */);
    expect(c.area).toBeCloseTo(16);
    expect(c.hitInContact).toBe(false);
  });

  it('a small foot under a long arm tips over', () => {
    // foot 2 × 2 under an arm 30 long: on the foot's bottom the centre of mass is far outside it
    const m = merge(box([0, 0, 0], [2, 2, 1]), box([0, 0, 1], [30, 2, 2]));
    const c = contactRegion(m.positions, m.indices, [0, 0, -1]);
    expect(c.area).toBeCloseTo(4);
    expect(c.stable).toBe(false);
    // on its long side it stands
    expect(contactRegion(m.positions, m.indices, [0, -1, 0]).stable).toBe(true);
  });

  it('a slanted facet rests on an edge', () => {
    // a box seen along a diagonal normal: only an edge reaches the extreme
    const m = merge(box([0, 0, 0], [10, 10, 10]));
    const c = contactRegion(m.positions, m.indices, [Math.SQRT1_2, 0, Math.SQRT1_2]);
    expect(c.triangles.length).toBe(0);
    expect(c.footprint).toBeCloseTo(0);
    expect(c.stable).toBe(false);
  });
});

describe('hull2d', () => {
  it('keeps the corners only', () => {
    expect(hull2d([[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5], [0.5, 0]]).length).toBe(4);
  });
});
