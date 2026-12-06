import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { importBuffer, withOffset } from '../src/io/import';
import { placeOnPlate } from '../src/core/model/arrange';

const load = (f: string) => { const b = readFileSync(`test/fixtures/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

describe('import pipeline', () => {
  it('imports every STL fixture, re-centred on the plate', () => {
    for (const f of readdirSync('test/fixtures').filter((f) => f.endsWith('.stl'))) {
      const r = importBuffer(load(f), f);
      expect(r.format).toBe('stl');
      expect(r.parts).toHaveLength(1);
      const { bounds: b, analysis } = r.parts[0];
      expect(b.min[2]).toBeCloseTo(0, 5);
      expect(b.min[0] + b.max[0]).toBeCloseTo(0, 4);
      expect(b.min[1] + b.max[1]).toBeCloseTo(0, 4);
      if (!f.startsWith('broken_')) expect(analysis.watertight).toBe(true);
      if (f.startsWith('broken_Bracket')) expect(analysis.openEdges).toBeGreaterThan(0);
    }
  });
  it('drops triangles whose corners weld together, so they raise no false edge errors', () => {
    // Unit cube as a binary STL, plus a sliver: two corners 1e-6 mm apart collapse onto one cube edge.
    const c = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
    const faces = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
    const tris = faces.map((f) => f.map((i) => c[i]));
    tris.push([[0, 0, 0], [1e-6, 0, 0], [1, 0, 0]]);
    const buf = new ArrayBuffer(84 + tris.length * 50);
    const dv = new DataView(buf);
    dv.setUint32(80, tris.length, true);
    tris.forEach((t, i) => t.forEach((v, k) => v.forEach((x, a) => dv.setFloat32(84 + i * 50 + 12 + k * 12 + a * 4, x, true))));
    const r = importBuffer(buf, 'Sliver.stl');
    expect(r.parts[0].analysis).toMatchObject({ triangles: 12, watertight: true, openEdges: 0, flippedTriangles: 0 });
    expect(r.parts[0].mesh.indices.length).toBe(36);
    expect(r.warnings).toEqual(['Sliver: removed 1 zero-size triangle.']);
  });
  it('rejects unknown formats with a plain message', () => {
    expect(() => importBuffer(new ArrayBuffer(8), 'part.xyz')).toThrow(/unsupported file type/);
  });
  it('composes a placement with the re-centring offset', () => {
    // 90° about Z, then translate (10,0,0); offset (1,2,3) is rotated before being added
    const rotZ = [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1];
    expect(withOffset(rotZ, [1, 2, 3]).slice(12, 15)).toEqual([8, 1, 3]);
  });
});

describe('first placement', () => {
  const area = { min: [-100, -100, 0] as [number, number, number], max: [100, 100, 100] as [number, number, number] };
  const overlap = (a: number[], b: number[]) => !(a[2] <= b[0] || a[0] >= b[2] || a[3] <= b[1] || a[1] >= b[3]);
  it('puts parts in free spots that do not overlap existing parts or each other', () => {
    const existing = [{ min: [-90, -90, 0] as [number, number, number], max: [0, 0, 10] as [number, number, number] }];
    const fp = [{ x: 40, y: 30 }, { x: 60, y: 20 }, { x: 20, y: 20 }];
    const c = placeOnPlate(fp, area, existing);
    const rects = c.map((p, i) => [p[0] - fp[i].x / 2, p[1] - fp[i].y / 2, p[0] + fp[i].x / 2, p[1] + fp[i].y / 2]);
    for (const r of rects) {
      expect(overlap(r, [-90, -90, 0, 0])).toBe(false);
      expect(r[0]).toBeGreaterThanOrEqual(-90); expect(r[2]).toBeLessThanOrEqual(90);
      expect(r[1]).toBeGreaterThanOrEqual(-90); expect(r[3]).toBeLessThanOrEqual(90);
    }
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i], rects[j])).toBe(false);
  });
  it('with a point to stay near, takes the free spot closest to it (a duplicate lands next to its original)', () => {
    // the original sits top right; the first free spot in scan order is bottom left
    const original = { min: [50, 50, 0] as [number, number, number], max: [70, 70, 10] as [number, number, number] };
    const [first] = placeOnPlate([{ x: 20, y: 20 }], area, [original]);
    const [next] = placeOnPlate([{ x: 20, y: 20 }], area, [original], undefined, undefined, undefined, [[60, 60]]);
    expect(first[0]).toBeLessThan(0);
    expect(Math.hypot(next[0] - 60, next[1] - 60)).toBeLessThanOrEqual(30 + 1e-9);
    expect(overlap([next[0] - 10, next[1] - 10, next[0] + 10, next[1] + 10], [50, 50, 70, 70])).toBe(false);
  });
  it('puts what does not fit in front of the plate', () => {
    const c = placeOnPlate([{ x: 500, y: 10 }], area, []);
    expect(c[0][1]).toBeLessThan(-100);
  });
});
