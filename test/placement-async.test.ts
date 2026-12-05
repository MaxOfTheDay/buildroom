/** The overlap check in slices: same result as the straight run, and other work gets the thread in between. */
import { describe, expect, it } from 'vitest';
import { checkPlacement, checkPlacementAsync, clearPlacementCache, nextTask } from '../src/geometry/placement';
import { boxMesh } from '../src/geometry/client';
import { subdivide } from '../src/geometry/subdivide';
import type { Mesh } from '../src/geometry/mesh';

let m: Mesh = boxMesh(20, 20, 20);
for (let i = 0; i < 4; i++) m = subdivide(m); // ~3k triangles
const meshes: Record<string, Mesh> = { m };
const get = (id: string) => meshes[id];
// a 6 × 6 grid of copies 2 mm apart: every neighbour is closer than the 3 mm spacing
const items = Array.from({ length: 36 }, (_, k) => ({ id: `c${k}`, meshId: 'm', matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, (k % 6) * 22, Math.floor(k / 6) * 22, 0, 1] }));

describe('overlap check in slices', () => {
  it('finds exactly what the straight run finds', async () => {
    clearPlacementCache();
    const a = checkPlacement(items, 3, get);
    clearPlacementCache();
    const b = await checkPlacementAsync(items, 3, get, undefined, 1);
    expect(b.pairs).toEqual(a.pairs);
    expect(a.pairs.length).toBe(110); // 60 side neighbours + 50 diagonal ones (2.8 mm apart)
  });

  it('lets other work run between slices, and stops when superseded', async () => {
    clearPlacementCache();
    const t0 = performance.now();
    let waited = -1;
    const run = { aborted: false };
    const check = checkPlacementAsync(items, 3, get, run, 2);
    void nextTask().then(() => { waited = performance.now() - t0; });
    const r = await check;
    const total = performance.now() - t0;
    expect(waited).toBeGreaterThanOrEqual(0);
    expect(waited).toBeLessThan(Math.max(25, total / 3)); // answered within a slice or so, not after the whole check
    clearPlacementCache();
    const stop = { aborted: false };
    const partial = checkPlacementAsync(items, 3, get, stop, 1);
    await nextTask();
    stop.aborted = true;
    expect((await partial).pairs.length).toBeLessThan(r.pairs.length);
  });
});
