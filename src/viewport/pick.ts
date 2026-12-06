/**
 * Fast picking for instanced parts (health review N4). Three's own InstancedMesh raycast tests every triangle of
 * every copy under the ray: 40 ms per 1M-triangle copy on the main thread, and hover picks every 120 ms.
 *
 * - Each drawn geometry gets a BVH built off the main thread (three-mesh-bvh's worker, `indirect`, so the index
 *   buffer and triangle ids never change) the first time it is picked. With it a ray costs microseconds.
 * - Until it is ready, a click still tests the full surface (exact, as before); hover tests the part's coarsest
 *   detail level instead, which is plenty to name what the pointer is over.
 */
import * as THREE from 'three/webgpu';
import type { MeshBVH } from 'three-mesh-bvh';

type WithBvh = THREE.BufferGeometry & { boundsTree?: MeshBVH };

let generator: { generate(g: THREE.BufferGeometry, o: object): Promise<MeshBVH> } | null | undefined;
const building = new WeakSet<THREE.BufferGeometry>();

/** Start building the geometry's BVH in a worker, once. No Worker (tests, very old browsers): never. */
export function requestBvh(g: THREE.BufferGeometry) {
  const geo = g as WithBvh;
  if (geo.boundsTree || building.has(g) || generator === null) return;
  building.add(g);
  void (async () => {
    try {
      if (generator === undefined) {
        if (typeof Worker === 'undefined') { generator = null; return; }
        const { GenerateMeshBVHWorker } = await import('three-mesh-bvh/worker');
        generator = new GenerateMeshBVHWorker();
      }
      const bvh = await generator!.generate(g, { indirect: true });
      // a geometry disposed meanwhile is simply never picked again
      geo.boundsTree = bvh;
    } catch (e) {
      console.warn('picking BVH build failed; picking stays exact but slower', e);
    }
  })();
}

/** Free a geometry's BVH with the geometry. */
export function dropBvh(g: THREE.BufferGeometry) { delete (g as WithBvh).boundsTree; }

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
