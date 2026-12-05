import { describe, expect, it, beforeEach } from 'vitest';
import { checkPlacement, clearPlacementCache, minScaleOf, placementCacheStats } from '../src/geometry/placement';
import { boxMesh } from '../src/geometry/client';
import { subdivide } from '../src/geometry/subdivide';
import type { Mesh } from '../src/geometry/mesh';

const T = (x: number, y = 0, z = 0) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const meshes: Record<string, Mesh> = { cube: boxMesh(10, 10, 10), small: boxMesh(2, 2, 2) };
// hollow box: outer 20 mm, inner cavity 16 mm (inner faces wound inwards)
{
  const o = boxMesh(20, 20, 20), i = boxMesh(16, 16, 16);
  const ip = i.positions.map((v, k) => (k % 3 === 2 ? v + 2 : v));
  const ii = new Uint32Array(i.indices.length);
  for (let t = 0; t < ii.length; t += 3) { ii[t] = i.indices[t] + 8; ii[t + 1] = i.indices[t + 2] + 8; ii[t + 2] = i.indices[t + 1] + 8; }
  meshes.hollow = { positions: Float32Array.from([...o.positions, ...ip]), indices: Uint32Array.from([...o.indices, ...ii]) };
}
const get = (id: string) => meshes[id];
beforeEach(clearPlacementCache);

describe('placement check', () => {
  it('finds overlaps, too-close pairs and leaves spaced parts alone', () => {
    const r = checkPlacement([
      { id: 'a', meshId: 'cube', matrix: T(0) },
      { id: 'b', meshId: 'cube', matrix: T(8) },     // overlaps a by 2 mm
      { id: 'c', meshId: 'cube', matrix: T(30) },    // 10 mm gap to d? d at 41.5 → 1.5 mm gap
      { id: 'd', meshId: 'cube', matrix: T(41.5) },
      { id: 'e', meshId: 'cube', matrix: T(100) },
    ], 3, get);
    const by = Object.fromEntries(r.pairs.map((p) => [`${p.a}${p.b}`, p]));
    expect(by.ab.kind).toBe('collision');
    expect(by.cd.kind).toBe('spacing');
    expect(by.cd.distance).toBeCloseTo(1.5, 3);
    expect(by.cd.point[0]).toBeCloseTo(35.75, 3);
    expect(r.pairs).toHaveLength(2);
  });

  it('flags a part buried in solid material but allows one inside a cavity', () => {
    const solid = checkPlacement([{ id: 'a', meshId: 'cube', matrix: T(0) }, { id: 'b', meshId: 'small', matrix: T(0, 0, 4) }], 1, get);
    expect(solid.pairs.map((p) => p.kind)).toEqual(['collision']);
    const cavity = checkPlacement([{ id: 'h', meshId: 'hollow', matrix: T(0) }, { id: 's', meshId: 'small', matrix: T(0, 0, 9) }], 1, get);
    expect(cavity.pairs).toEqual([]);
  });

  it('re-uses baked copies until the transform changes', () => {
    const items = [{ id: 'a', meshId: 'cube', matrix: T(0) }, { id: 'b', meshId: 'cube', matrix: T(20) }];
    expect(checkPlacement(items, 3, get).pairs).toEqual([]);
    items[1].matrix = T(11);
    expect(checkPlacement(items, 3, get).pairs.map((p) => p.kind)).toEqual(['spacing']);
  });
});

describe('placement check with shared BVHs', () => {
  it('keeps one BVH per mesh however many copies there are', () => {
    const items = Array.from({ length: 50 }, (_, k) => ({ id: `c${k}`, meshId: 'cube', matrix: T(k * 20) }));
    expect(checkPlacement(items, 3, get).pairs).toEqual([]);
    expect(placementCacheStats()).toEqual({ meshes: 1, copies: 50 });
    expect(checkPlacement(items.slice(0, 10), 3, get).pairs).toEqual([]);
    expect(placementCacheStats()).toEqual({ meshes: 1, copies: 10 });
  });

  it('measures rotated and scaled copies in world millimetres', () => {
    // a cube scaled ×2 (20 mm, centred on x = 0) and a cube turned 90° about Z, 4 mm from it
    const S2 = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1];
    const R = (x: number) => [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];
    const near = checkPlacement([{ id: 'a', meshId: 'cube', matrix: S2 }, { id: 'b', meshId: 'cube', matrix: R(19) }], 5, get);
    expect(near.pairs.map((p) => p.kind)).toEqual(['spacing']);
    expect(near.pairs[0].distance).toBeCloseTo(4, 3);
    const hit = checkPlacement([{ id: 'a', meshId: 'cube', matrix: S2 }, { id: 'b', meshId: 'cube', matrix: R(12) }], 5, get);
    expect(hit.pairs.map((p) => p.kind)).toEqual(['collision']);
    // inside the scaled cube, not touching its surface
    const buried = checkPlacement([{ id: 'a', meshId: 'cube', matrix: S2 }, { id: 'b', meshId: 'small', matrix: T(0, 0, 8) }], 1, get);
    expect(buried.pairs.map((p) => p.kind)).toEqual(['collision']);
  });

  it('knows how much a transform can shrink a length', () => {
    expect(minScaleOf(T(5))).toBeCloseTo(1, 6);
    expect(minScaleOf([0.5, 0, 0, 0, 0, 3, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1])).toBeCloseTo(0.5, 6);
    const c = Math.cos(0.7), s = Math.sin(0.7); // rotation then non-uniform scale
    expect(minScaleOf([c * 0.4, s * 0.4, 0, 0, -s * 3, c * 3, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])).toBeCloseTo(0.4, 6);
  });
});

describe('placement check on a real part', () => {
  it('measures stacked copies correctly (regression: BVH-vs-BVH distance was 0)', async () => {
    const { readFileSync } = await import('node:fs');
    const { importBuffer } = await import('../src/io/import');
    const b = readFileSync('test/fixtures/Lever_arm.stl');
    meshes.lever = importBuffer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 'Lever_arm.stl').parts[0].mesh;
    const r = checkPlacement([{ id: 'a', meshId: 'lever', matrix: T(0) }, { id: 'b', meshId: 'lever', matrix: T(0, 0, 10) }], 3, get);
    expect(r.pairs.map((p) => p.kind)).toEqual(['spacing']);
    expect(r.pairs[0].distance).toBeCloseTo(2, 3);
    expect(checkPlacement([{ id: 'a', meshId: 'lever', matrix: T(0) }, { id: 'b', meshId: 'lever', matrix: T(0, 0, 11) }], 3, get).pairs).toEqual([]);
  });
});

describe('cross-sections', () => {
  it('sums slice areas over copies, with cavities subtracted', async () => {
    const { crossSections } = await import('../src/geometry/placement');
    const r = crossSections([{ id: 'a', meshId: 'cube', matrix: T(0) }, { id: 'b', meshId: 'cube', matrix: T(30, 0, 5) }, { id: 'h', meshId: 'hollow', matrix: T(80) }], 1, get);
    expect(r.areas.length).toBe(20);
    expect(r.areas[0]).toBeCloseTo(100 + 400, 1);          // cube a + hollow's solid floor
    expect(r.areas[7]).toBeCloseTo(100 + 100 + 400 - 256, 1); // both cubes + hollow wall ring
    expect(r.areas[12]).toBeCloseTo(100 + 400 - 256, 1);
    expect(r.areas[19]).toBeCloseTo(400, 1);              // hollow's lid
  });
});

describe('placement check on dense meshes', () => {
  // a 10 mm cube subdivided to ~196k triangles: the cost must follow where the surfaces meet,
  // not the triangle count (the old per-triangle overlap test took minutes on 0.35M-triangle scans)
  let dense = boxMesh(10, 10, 10);
  for (let k = 0; k < 7; k++) dense = subdivide(dense);
  const getDense = (id: string) => (id === 'dense' ? dense : meshes[id]);

  it('finds a collision, a too-close pair and a clear pair quickly, with the exact gap', () => {
    const t = performance.now();
    const r = checkPlacement([
      { id: 'a', meshId: 'dense', matrix: T(0) },
      { id: 'b', meshId: 'dense', matrix: T(9) },      // overlaps a by 1 mm
      { id: 'c', meshId: 'dense', matrix: T(40) },
      { id: 'd', meshId: 'dense', matrix: T(51.25) },  // 1.25 mm gap to c
      { id: 'e', meshId: 'dense', matrix: T(80) },
      { id: 'f', meshId: 'dense', matrix: T(93.5) },   // 3.5 mm gap to e: fine
    ], 3, getDense);
    const ms = performance.now() - t;
    const by = Object.fromEntries(r.pairs.map((p) => [`${p.a}${p.b}`, p]));
    expect(by.ab?.kind).toBe('collision');
    expect(by.cd?.kind).toBe('spacing');
    expect(by.cd.distance).toBeCloseTo(1.25, 3);
    expect(by.ef).toBeUndefined();
    expect(r.pairs).toHaveLength(2);
    expect(ms).toBeLessThan(5000); // ~0.3 s here; minutes before
  });
});
