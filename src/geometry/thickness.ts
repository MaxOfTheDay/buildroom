import { BufferAttribute, BufferGeometry, DoubleSide, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { Mesh } from './mesh';

export interface ThicknessResult {
  /** wall thickness per triangle in mm (Infinity = no opposite wall found) */
  perTriangle: Float32Array;
  thinTriangles: number;
  minThickness: number;
}

/**
 * Ray-based wall thickness: from each triangle centroid, cast along the inward
 * normal and measure the distance to the first wall hit (BVH accelerated).
 * `range` limits the triangles measured (for splitting work across workers);
 * perTriangle then holds only that range. The BVH is built `indirect`, so the
 * mesh's index buffer is never reordered (triangle ids stay valid).
 */
export function wallThickness(mesh: Mesh, minWall: number, maxDistance = 50, range?: [number, number], onChunk?: (from: number, values: Float32Array) => void, chunk = 8192): ThicknessResult {
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  geom.setIndex(new BufferAttribute(mesh.indices, 1));
  const bvh = new MeshBVH(geom, { indirect: true });

  const p = mesh.positions, ix = mesh.indices;
  const [t0, t1] = range ?? [0, ix.length / 3];
  const out = new Float32Array(t1 - t0);
  const ray = new Ray();
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), e1 = new Vector3(), e2 = new Vector3();
  let thin = 0, min = Infinity;

  let flushed = t0;
  for (let t = t0; t < t1; t++) {
    if (onChunk && t - flushed >= chunk) { onChunk(flushed, out.slice(flushed - t0, t - t0)); flushed = t; }
    a.fromArray(p, ix[t * 3] * 3);
    b.fromArray(p, ix[t * 3 + 1] * 3);
    c.fromArray(p, ix[t * 3 + 2] * 3);
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    n.crossVectors(e1, e2);
    const len = n.length();
    if (len < 1e-12) { out[t - t0] = Infinity; continue; }
    n.divideScalar(-len); // inward
    ray.origin.copy(a).add(b).add(c).divideScalar(3).addScaledVector(n, 1e-3);
    ray.direction.copy(n);
    const hit = bvh.raycastFirst(ray, DoubleSide, 0, maxDistance);
    const d = hit ? hit.distance + 1e-3 : Infinity;
    out[t - t0] = d;
    if (d < min) min = d;
    if (d < minWall) thin++;
  }
  if (onChunk && flushed < t1) onChunk(flushed, out.slice(flushed - t0));
  geom.dispose();
  return { perTriangle: out, thinTriangles: thin, minThickness: min };
}
