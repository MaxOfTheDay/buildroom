import { describe, expect, it, beforeEach } from 'vitest';
import { crossSections, crossSectionsExact, clearCrossSections, crossSectionCacheSize } from '../src/geometry/cross-sections';
import { boxMesh } from '../src/geometry/client';
import { subdivide } from '../src/geometry/subdivide';
import type { Mesh } from '../src/geometry/mesh';

/** Column-major: turn `a` about Z, tilt `b` about X, scale s, then translate. */
function M(a: number, b: number, s: [number, number, number], t: [number, number, number]): number[] {
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  // R = Rz(a) · Rx(b), then columns scaled by s
  const R = [[ca, -sa * cb, sa * sb], [sa, ca * cb, -ca * sb], [0, sb, cb]];
  return [R[0][0] * s[0], R[1][0] * s[0], R[2][0] * s[0], 0, R[0][1] * s[1], R[1][1] * s[1], R[2][1] * s[1], 0, R[0][2] * s[2], R[1][2] * s[2], R[2][2] * s[2], 0, t[0], t[1], t[2], 1];
}

// a rounded, uneven part: a subdivided box pushed into a lumpy shape, so slices change with height
function lumpy(): Mesh {
  let m = boxMesh(30, 20, 40);
  for (let i = 0; i < 3; i++) m = subdivide(m);
  const p = m.positions;
  for (let v = 0; v < p.length; v += 3) { const k = 1 + 0.25 * Math.sin(p[v + 2] / 6); p[v] *= k; p[v + 1] *= 2 - k; }
  return m;
}
const meshes: Record<string, Mesh> = { lumpy: lumpy(), box: boxMesh(10, 10, 10) };
const get = (id: string) => meshes[id];

/** Enclosed volume of a closed mesh (divergence theorem). */
function volume(m: Mesh) {
  const p = m.positions, ix = m.indices;
  let v = 0;
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    v += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
  }
  return Math.abs(v);
}

function maxDiff(a: Float32Array, b: Float32Array) {
  let d = 0, peak = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i++) { d = Math.max(d, Math.abs((a[i] ?? 0) - (b[i] ?? 0))); peak = Math.max(peak, b[i] ?? 0); }
  return d / peak;
}

describe('cached cross-sections', () => {
  beforeEach(() => clearCrossSections());

  it('matches slicing every copy in world space (turned, tilted, scaled, raised)', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const items = Array.from({ length: 24 }, (_, i) => ({
      id: `c${i}`, meshId: i % 5 ? 'lumpy' : 'box',
      matrix: M(rnd() * 6.3, i % 3 === 0 ? rnd() * 1.2 : 0, i % 4 === 0 ? [1.2, 0.9, 1.1] : [1, 1, 1], [rnd() * 200 - 100, rnd() * 200 - 100, rnd() * 60]),
    }));
    const fast = crossSections(items, 1, get), exact = crossSectionsExact(items, 1, get);
    expect(fast.areas.length).toBe(exact.areas.length);
    expect(maxDiff(fast.areas, exact.areas)).toBeLessThan(0.01); // within 1% of the peak
  });

  it('splits the areas by group, and the groups add up to the whole', () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, meshId: i % 3 ? 'lumpy' : 'box', matrix: M(i, 0, [1, 1, 1], [i * 20, 0, i * 4]), group: i % 3 ? 'L' : 'B' }));
    const r = crossSections([...items, { id: 'free', meshId: 'box', matrix: M(0, 0, [1, 1, 1], [0, 90, 0]) }], 1, get);
    const only = (g: string) => crossSections(items.filter((it) => it.group === g), 1, get).areas;
    expect(Object.keys(r.groups ?? {}).sort()).toEqual(['B', 'L']);
    for (const g of ['B', 'L']) {
      const a = r.groups![g], o = only(g);
      expect(a.length).toBe(r.areas.length);
      o.forEach((v, k) => expect(a[k]).toBeCloseTo(v, 3));
    }
    const box = crossSections([{ id: 'free', meshId: 'box', matrix: M(0, 0, [1, 1, 1], [0, 90, 0]) }], 1, get).areas;
    r.areas.forEach((v, k) => expect(v).toBeCloseTo(r.groups!.B[k] + r.groups!.L[k] + (box[k] ?? 0), 2));
    expect(crossSections(items.map(({ id, meshId, matrix }) => ({ id, meshId, matrix })), 1, get).groups).toBeUndefined();
  });

  it('shares one profile between copies that only turn about Z or move', () => {
    const items = Array.from({ length: 50 }, (_, i) => ({ id: `c${i}`, meshId: 'lumpy', matrix: M(i * 0.37, 0, [1, 1, 1], [i * 3, -i, (i % 4) * 7.3]) }));
    const r = crossSections(items, 1, get);
    expect(crossSectionCacheSize()).toBe(1);
    expect(maxDiff(r.areas, crossSectionsExact(items, 1, get).areas)).toBeLessThan(0.01);
  });

  it('keeps a slice whose plane runs through a ring of vertices', () => {
    // a 10 mm cube subdivided once has a ring of vertices halfway up; raise it so that ring sits at z = 4.5,
    // the middle of slice 4 (the old slicer read 0 there, and half of it from the cached profile)
    const cube = subdivide(boxMesh(10, 10, 10));
    const lo = Math.min(...Array.from(cube.positions).filter((_, i) => i % 3 === 2));
    const items = [{ id: 'c', meshId: 'cube', matrix: M(0, 0, [1, 1, 1], [0, 0, -0.5 - lo]) }];
    const local = (id: string) => (id === 'cube' ? cube : undefined);
    for (const r of [crossSections(items, 1, local), crossSectionsExact(items, 1, local)]) {
      for (let k = 0; k < 9; k++) expect(r.areas[k]).toBeCloseTo(100, 0);
    }
  });

  it('averages each slice, so thin plates count and slices add up to the volume', () => {
    // a 0.6 mm plate from z = 0.2 to 0.8: its whole height lies inside slice 0, off the slice's middle plane
    const thin = boxMesh(10, 10, 0.6);
    const lo = Math.min(...Array.from(thin.positions).filter((_, i) => i % 3 === 2));
    const r = crossSections([{ id: 'p', meshId: 'plate', matrix: M(0, 0, [1, 1, 1], [0, 0, 0.2 - lo]) }], 1, () => thin);
    expect(r.areas[0]).toBeCloseTo(60, 0); // 100 mm² × 0.6 of the slice
    const lumpyItems = [{ id: 'l', meshId: 'lumpy', matrix: M(0.4, 0.3, [1, 1, 1], [0, 0, 7.3]) }];
    const sum = crossSections(lumpyItems, 1, get).areas.reduce((a, b) => a + b, 0);
    expect(Math.abs(sum - volume(meshes.lumpy)) / volume(meshes.lumpy)).toBeLessThan(0.005);
  });

  it('drops profiles of meshes that are gone or replaced', () => {
    const local: Record<string, Mesh> = { a: boxMesh(5, 5, 5) };
    crossSections([{ id: 'x', meshId: 'a', matrix: M(0, 0, [1, 1, 1], [0, 0, 0]) }], 1, (id) => local[id]);
    expect(crossSectionCacheSize()).toBe(1);
    delete local.a;
    crossSections([], 1, (id) => local[id]);
    expect(crossSectionCacheSize()).toBe(0);
  });
});
