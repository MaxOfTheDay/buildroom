import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { MeshBVH } from 'three-mesh-bvh';

// three-mesh-bvh's worker, stood in by a build on the spot (one job at a time, like the real one)
let builds = 0;
vi.mock('three-mesh-bvh/worker', () => ({
  GenerateMeshBVHWorker: class {
    running = false;
    async generate(g: THREE.BufferGeometry, o: object) {
      if (this.running) throw new Error('Already running job');
      this.running = true; builds++;
      await new Promise((r) => setTimeout(r, 5));
      this.running = false;
      return new MeshBVH(g, o);
    }
  },
}));

const { requestBvh } = await import('../../src/viewport/pick');

function geometry(pos: THREE.BufferAttribute, idx: Uint32Array) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', pos);
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g as THREE.BufferGeometry & { boundsTree?: MeshBVH };
}
const until = async (f: () => unknown) => { for (let k = 0; k < 200 && !f(); k++) await new Promise((r) => setTimeout(r, 5)); };

describe('picking BVH', () => {
  vi.stubGlobal('Worker', class {});
  const box = new THREE.BoxGeometry(10, 10, 10).toNonIndexed();
  const arr = box.getAttribute('position').array as Float32Array;
  const idx = Uint32Array.from({ length: arr.length / 3 }, (_, i) => i);

  it('a part drawn again over the same arrays (full detail levels arriving) keeps its BVH', async () => {
    const pos = new THREE.BufferAttribute(arr, 3);
    const a = geometry(pos, idx);
    requestBvh(a);
    await until(() => a.boundsTree);
    expect(a.boundsTree).toBeDefined();
    const n = builds;
    const b = geometry(new THREE.BufferAttribute(arr, 3), idx);
    requestBvh(b);
    expect(b.boundsTree).toBe(a.boundsTree); // at once, no second build
    expect(builds).toBe(n);
  });

  it('a redraw while the first build runs waits for it instead of building again', async () => {
    const idx2 = idx.slice();
    const a = geometry(new THREE.BufferAttribute(arr, 3), idx2), b = geometry(new THREE.BufferAttribute(arr, 3), idx2);
    const n = builds;
    requestBvh(a); requestBvh(b);
    await until(() => b.boundsTree);
    expect(b.boundsTree).toBe(a.boundsTree);
    expect(builds).toBe(n + 1);
  });

  it('other positions over the same index get their own BVH', async () => {
    const a = geometry(new THREE.BufferAttribute(arr, 3), idx);
    await until(() => { requestBvh(a); return a.boundsTree; });
    const b = geometry(new THREE.BufferAttribute(arr.slice(), 3), idx);
    requestBvh(b);
    expect(b.boundsTree).toBeUndefined();
    await until(() => b.boundsTree);
    expect(b.boundsTree).not.toBe(a.boundsTree);
  });
});
