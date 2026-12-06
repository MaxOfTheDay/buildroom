/**
 * Fast picking for instanced parts (health review N4). Three's own InstancedMesh raycast tests every triangle of
 * every copy under the ray: 40 ms per 1M-triangle copy on the main thread, and hover picks every 120 ms.
 *
 * - Each drawn geometry gets a BVH built off the main thread (three-mesh-bvh's worker, `indirect`, so the index
 *   buffer and triangle ids never change), started at idle once it is drawn (`requestBvhIdle`) or the first time it
 *   is picked, whichever comes first. With it a ray costs microseconds.
 * - Until it is ready, a click still tests the full surface (exact, as before); hover tests the part's coarsest
 *   detail level instead, which is plenty to name what the pointer is over.
 */
import * as THREE from 'three/webgpu';
import type { MeshBVH } from 'three-mesh-bvh';

type WithBvh = THREE.BufferGeometry & { boundsTree?: MeshBVH };

let generator: { generate(g: THREE.BufferGeometry, o: object): Promise<MeshBVH> } | null | undefined;
const building = new WeakSet<THREE.BufferGeometry>();
const failures = new WeakMap<THREE.BufferGeometry, number>();
/**
 * Builds run one after another: three-mesh-bvh's worker takes one job at a time and throws "Already running job"
 * for a second. Started side by side (idle queue, a hover, Label's surface probe), every build but the first used
 * to fail and its geometry was never tried again, so that part was picked by testing every triangle for good.
 */
let queue: Promise<unknown> = Promise.resolve();
/**
 * BVHs by index buffer. When a big part's full detail levels arrive after its quick coarse one, the part is drawn
 * again from new geometries over the same position and level-0 index arrays; the BVH built for the old level 0
 * still fits (indirect: the index is never reordered), so the new geometry takes it instead of waiting seconds for a
 * rebuild (meanwhile Label's ghost waited and hover tested the coarse level again).
 */
const byIndex = new WeakMap<ArrayLike<number>, MeshBVH>();
function adopt(geo: WithBvh): boolean {
  const idx = geo.getIndex()?.array, bvh = idx && byIndex.get(idx);
  if (!bvh || bvh.geometry.getAttribute('position')?.array !== geo.getAttribute('position')?.array) return false;
  geo.boundsTree = bvh;
  return true;
}

/** Start building the geometry's BVH in a worker, once. No Worker (tests, very old browsers): never. */
export function requestBvh(g: THREE.BufferGeometry) {
  const geo = g as WithBvh;
  if (geo.boundsTree || building.has(g) || generator === null || adopt(geo)) return;
  building.add(g);
  queue = queue.then(async () => {
    try {
      if (adopt(geo)) return; // an earlier geometry over the same arrays finished first
      if (generator === undefined) {
        if (typeof Worker === 'undefined') { generator = null; return; }
        const { GenerateMeshBVHWorker } = await import('three-mesh-bvh/worker');
        generator = new GenerateMeshBVHWorker();
      }
      if (generator === null) return;
      const bvh = await generator.generate(g, { indirect: true });
      // a geometry disposed meanwhile is simply never picked again
      geo.boundsTree = bvh;
      const idx = g.getIndex()?.array;
      if (idx) byIndex.set(idx, bvh);
    } catch (e) {
      // a later request may try again (twice at most): until then hover tests the coarsest level, clicks stay exact
      const n = (failures.get(g) ?? 0) + 1;
      failures.set(g, n);
      if (n < 3) building.delete(g);
      console.warn('picking BVH build failed; picking stays exact but slower', e);
    }
  });
}

/**
 * Build a drawn geometry's BVH ahead of the first hover, at idle, one geometry per idle slot: starting a build
 * copies the geometry to the worker on the main thread (~8 ms for a large part), which used to land on the first
 * hover over each part. Only geometries that are drawn are queued, so memory matches what hovering would build.
 */
const idleQueue = new Set<THREE.BufferGeometry>();
let idleScheduled = false;
export function requestBvhIdle(g: THREE.BufferGeometry) {
  if ((g as WithBvh).boundsTree || building.has(g) || generator === null || idleQueue.has(g) || adopt(g as WithBvh)) return;
  idleQueue.add(g);
  if (!idleScheduled) scheduleIdle();
}
function scheduleIdle() {
  idleScheduled = true;
  const run = () => {
    idleScheduled = false;
    const next = idleQueue.values().next();
    if (next.done) return;
    idleQueue.delete(next.value);
    requestBvh(next.value);
    if (idleQueue.size) scheduleIdle();
  };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2000 });
  else setTimeout(run, 50);
}

/** Free a geometry's BVH with the geometry. */
export function dropBvh(g: THREE.BufferGeometry) { delete (g as WithBvh).boundsTree; idleQueue.delete(g); }

const tmp = new THREE.Mesh();
const m4 = new THREE.Matrix4();
const sphere = new THREE.Sphere();

/**
 * Hits of `ray` on the first `mesh.count` copies of an instanced mesh, tested against `geometry` (the mesh's own,
 * or a coarser one for hover). Same result shape as three's InstancedMesh.raycast: `object` and `instanceId` set.
 */
export function raycastInstances(mesh: THREE.InstancedMesh, geometry: THREE.BufferGeometry, ray: THREE.Raycaster, out: THREE.Intersection[]) {
  const bvh = (geometry as WithBvh).boundsTree;
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  tmp.geometry = geometry;
  tmp.material = mesh.material;
  for (let k = 0; k < mesh.count; k++) {
    mesh.getMatrixAt(k, m4);
    tmp.matrixWorld.multiplyMatrices(mesh.matrixWorld, m4);
    sphere.copy(geometry.boundingSphere!).applyMatrix4(tmp.matrixWorld);
    if (!ray.ray.intersectsSphere(sphere)) continue;
    const from = out.length;
    if (bvh) bvh.raycastObject3D(tmp, ray, out);
    else THREE.Mesh.prototype.raycast.call(tmp, ray, out);
    for (let i = from; i < out.length; i++) { out[i].object = mesh; out[i].instanceId = k; }
  }
}
