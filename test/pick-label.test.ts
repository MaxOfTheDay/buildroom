import { describe, expect, it } from 'vitest';
import { labelFrame, labelRibbons, labelSurface, type SurfaceProbe } from '../src/geometry/label-surface';

const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** A plane y = 0 facing −y, with a step 1 mm deep for x > 3 when `step`. */
const plane = (step = false): SurfaceProbe => (o, d) => {
  if (d[1] <= 0) return undefined;
  const target = step && o[0] > 3 ? 1 : 0;
  return { distance: (target - o[1]) / d[1], normal: [0, -1, 0] };
};
/** A vertical cylinder of radius r about Z, probed along any direction (first hit from outside). */
const cylinder = (r: number): SurfaceProbe => (o, d) => {
  const a = d[0] ** 2 + d[1] ** 2, b = 2 * (o[0] * d[0] + o[1] * d[1]), c = o[0] ** 2 + o[1] ** 2 - r * r;
  const disc = b * b - 4 * a * c;
  if (a < 1e-12 || disc < 0) return undefined;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  if (t < 0) return undefined;
  const p = [o[0] + d[0] * t, o[1] + d[1] * t];
  return { distance: t, normal: [p[0] / r, p[1] / r, 0] };
};

describe('label frame', () => {
  it('is orthonormal and tangent on a slope, text level', () => {
    const n = [0.06, -0.72, 0.69];
    const l = Math.hypot(...n), nn = n.map((x) => x / l);
    const { u, v } = labelFrame(nn);
    expect(dot(u, nn)).toBeCloseTo(0, 9);
    expect(dot(v, nn)).toBeCloseTo(0, 9);
    expect(dot(u, v)).toBeCloseTo(0, 9);
    expect(u[2]).toBeCloseTo(0, 9);  // level
    expect(v[2]).toBeGreaterThan(0);  // up the slope
  });
  it('turns about the normal', () => {
    const { u } = labelFrame([0, -1, 0], 90);
    expect(u[2]).toBeCloseTo(1, 9);    // text now runs up
  });
});

describe('label on the surface', () => {
  it('fits on a flat face, not across a step or off the part', () => {
    expect(labelSurface(plane(), '01', 5, [0, 0, 0], [0, -1, 0]).fit).toBe('ok');
    expect(labelSurface(plane(true), '01', 5, [0, 0, 0], [0, -1, 0]).fit).toBe('edge');
    expect(labelSurface((o, d) => (o[0] > 3 ? undefined : plane()(o, d)), '01', 5, [0, 0, 0], [0, -1, 0]).fit).toBe('edge');
  });

  it('wraps onto a cylinder: every point of the label lies on it', () => {
    const r = 30;
    const s = labelSurface(cylinder(r), 'TREE-01', 5, [0, -r, 10], [0, -1, 0], { spacing: 0.25 });
    expect(s.fit).toBe('ok');
    for (const x of [-14, -7, 0, 7, 14]) for (const y of [-2, 0, 2]) {
      const p = s.at(x, y);
      expect(Math.hypot(p[0], p[1])).toBeCloseTo(r, 1);   // on the surface, not floating or buried
    }
    const ribbons = labelRibbons('TREE-01', 5, s, 0);
    for (let k = 0; k < ribbons.positions.length; k += 3) expect(Math.abs(Math.hypot(ribbons.positions[k], ribbons.positions[k + 1]) - r)).toBeLessThan(0.15);
  });

  it('says when it bends too much', () => {
    // 60 mm of text on a 10 mm radius would wrap more than half way round
    expect(labelSurface(cylinder(10), 'ABCDEFGHIJKL', 5, [0, -10, 0], [0, -1, 0]).fit).not.toBe('ok');
  });

  it('averages the normal over the footprint (a facet normal is not used as is)', () => {
    const s = labelSurface(cylinder(20), '0', 5, [0, -20, 0], [0.3, -0.95, 0]);
    expect(Math.abs(s.n[0])).toBeLessThan(0.05);
  });
});
