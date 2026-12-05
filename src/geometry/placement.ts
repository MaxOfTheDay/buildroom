/**
 * Placement check: which placed copies touch, overlap or sit closer than a minimum spacing.
 * Runs in the geometry worker. Each copy is baked to world space once and gets its own BVH,
 * cached by instance id + mesh + transform, so moving one part rebuilds one BVH only.
 *
 * Broad phase: world boxes grown by the spacing, sweep along X. Narrow phase: three-mesh-bvh
 * surface intersection, then containment (a vertex of one inside the other by ray parity,
 * so a small part inside a hollow part's cavity is fine), then the closest distance.
 */
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Ray, Vector3 } from 'three';
import { MeshBVH, type HitPointInfo } from 'three-mesh-bvh';
import type { Mesh } from './mesh';
import type { Vec3 } from '../core/model/types';

export interface PlacementItem { id: string; meshId: string; matrix: number[] }
export interface PlacementPair {
  a: string; b: string;
  kind: 'collision' | 'spacing';
  distance: number;                  // 0 for a collision
  point: Vec3;                       // where to look (world)
}
export interface PlacementReport { pairs: PlacementPair[]; checkedPairs: number; ms: number }

interface Baked { key: string; geom: BufferGeometry; bvh: MeshBVH; min: Vec3; max: Vec3; probe: Vec3 }
const cache = new Map<string, Baked>();
const IDENTITY = new Matrix4();

function bake(item: PlacementItem, mesh: Mesh): Baked {
  const key = `${item.meshId}|${item.matrix.map((v) => v.toFixed(5)).join(',')}`;
  const hit = cache.get(item.id);
  if (hit && hit.key === key) return hit;
  const m = item.matrix, p = mesh.positions, n = p.length / 3;
  const w = new Float32Array(p.length);
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < n; k++) {
    const x = p[k * 3], y = p[k * 3 + 1], z = p[k * 3 + 2];
    for (let r = 0; r < 3; r++) {
      const v = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
      w[k * 3 + r] = v;
      if (v < min[r]) min[r] = v;
      if (v > max[r]) max[r] = v;
    }
  }
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(w, 3));
  geom.setIndex(new BufferAttribute(mesh.indices, 1));
  const bvh = new MeshBVH(geom, { indirect: true });
  geom.boundsTree = bvh;
  const b: Baked = { key, geom, bvh, min, max, probe: [w[0], w[1], w[2]] };
  cache.set(item.id, b);
  return b;
}

/** Is world point `p` inside the closed surface of `b`? Ray parity along a slightly skewed direction. */
function inside(b: Baked, p: Vec3): boolean {
  if (p[0] < b.min[0] || p[1] < b.min[1] || p[2] < b.min[2] || p[0] > b.max[0] || p[1] > b.max[1] || p[2] > b.max[2]) return false;
  const ray = new Ray(new Vector3(...p), new Vector3(0.5773, 0.5774, 0.5775).normalize());
  return b.bvh.raycast(ray, DoubleSide).length % 2 === 1;
}

export function checkPlacement(items: PlacementItem[], spacing: number, getMesh: (meshId: string) => Mesh | undefined, signal?: { aborted: boolean }): PlacementReport {
  const t0 = performance.now();
  const live = new Set(items.map((i) => i.id));
  for (const id of cache.keys()) if (!live.has(id)) cache.delete(id);

  const baked: { item: PlacementItem; b: Baked }[] = [];
  for (const item of items) {
    const mesh = getMesh(item.meshId);
    if (mesh) baked.push({ item, b: bake(item, mesh) });
  }
  const order = baked.map((_, k) => k).sort((a, c) => baked[a].b.min[0] - baked[c].b.min[0]);
  const pairs: PlacementPair[] = [];
  const t1: HitPointInfo = { point: new Vector3(), distance: 0, faceIndex: 0 };
  const t2: HitPointInfo = { point: new Vector3(), distance: 0, faceIndex: 0 };
  let checked = 0;
  for (let x = 0; x < order.length; x++) {
    if (signal?.aborted) break;
    const A = baked[order[x]];
    for (let y = x + 1; y < order.length; y++) {
      const B = baked[order[y]];
      if (B.b.min[0] > A.b.max[0] + spacing) break; // sweep: nothing further along X can be near
      if (B.b.min[1] > A.b.max[1] + spacing || A.b.min[1] > B.b.max[1] + spacing) continue;
      if (B.b.min[2] > A.b.max[2] + spacing || A.b.min[2] > B.b.max[2] + spacing) continue;
      checked++;
      const [a, b] = A.item.id < B.item.id ? [A, B] : [B, A];
      if (a.b.bvh.intersectsGeometry(b.b.geom, IDENTITY) || inside(a.b, b.b.probe) || inside(b.b, a.b.probe)) {
        // overlap: point at the centre of the shared box
        const c: Vec3 = [0, 1, 2].map((r) => (Math.max(a.b.min[r], b.b.min[r]) + Math.min(a.b.max[r], b.b.max[r])) / 2) as Vec3;
        pairs.push({ a: a.item.id, b: b.item.id, kind: 'collision', distance: 0, point: c });
        continue;
      }
      if (spacing <= 0) continue;
      const hit = a.b.bvh.closestPointToGeometry(b.b.geom, IDENTITY, t1, t2, 0, spacing);
      if (hit && t1.distance < spacing) {
        pairs.push({ a: a.item.id, b: b.item.id, kind: 'spacing', distance: t1.distance,
          point: [(t1.point.x + t2.point.x) / 2, (t1.point.y + t2.point.y) / 2, (t1.point.z + t2.point.z) / 2] });
      }
    }
  }
  return { pairs, checkedPairs: checked, ms: performance.now() - t0 };
}

/** Tests: forget cached BVHs. */
export const clearPlacementCache = () => cache.clear();
