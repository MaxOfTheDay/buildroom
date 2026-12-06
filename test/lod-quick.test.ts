/** Coarse first: large meshes come with one quick level and are marked for their full levels; small ones get them at once. */
import { describe, expect, it } from 'vitest';
import { quickLods, buildLods, QUICK_FROM_TRIANGLES } from '../src/geometry/lod';
import { subdivide } from '../src/geometry/subdivide';
import { boxMesh, MeshRegistry } from '../src/geometry/client';
import type { Mesh } from '../src/geometry/mesh';

const grow = (m: Mesh, min: number) => { while (m.indices.length / 3 < min) m = subdivide(m); return m; };

describe('quick detail levels', () => {
  it('gives small meshes their full levels and no refine', async () => {
    const m = grow(boxMesh(20, 20, 20), 10_000);
    const q = await quickLods(m);
    expect(q.refine).toBe(false);
    expect(q.lods.map((l) => l.length)).toEqual((await buildLods(m)).map((l) => l.length));
  });

  it('gives large meshes the full mesh plus one coarse level, and asks for the rest', async () => {
    const m = grow(boxMesh(20, 20, 20), QUICK_FROM_TRIANGLES);
    const q = await quickLods(m);
    expect(q.refine).toBe(true);
    expect(q.lods[0]).toBe(m.indices);
    expect(q.lods).toHaveLength(2);
    expect(q.lods[1].length / 3).toBeLessThanOrEqual(Math.ceil(m.indices.length / 3 * 0.07));
    expect(q.lods[1].length % 3).toBe(0);
  }, 30_000);
});

describe('MeshRegistry.setLods', () => {
  it('swaps the levels, keeps level 0 and tells listeners', () => {
    const r = new MeshRegistry();
    const m = boxMesh(10, 10, 10);
    r.add('m', m.positions, [m.indices]);
    const seen: string[] = [];
    r.onChange((id) => seen.push(id));
    const coarse = m.indices.slice(0, 12);
    r.setLods('m', [m.indices, coarse]);
    expect(r.info('m')!.lodTriangles).toEqual([12, 4]);
    expect(r.buffers('m')!.lods[1]).toBe(coarse);
    expect(seen).toEqual(['m']);
    r.setLods('unknown', [m.indices]);
    expect(seen).toEqual(['m']);
  });
});
