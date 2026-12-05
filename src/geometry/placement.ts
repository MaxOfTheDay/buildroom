/**
 * Placement check: which placed copies touch, overlap or sit closer than a minimum spacing.
 * Runs in the geometry worker. Each copy is baked to world space once and gets its own BVH,
 * cached by instance id + mesh + transform, so moving one part rebuilds one BVH only.
 *
 * Broad phase: world boxes grown by the spacing, sweep along X. Narrow phase: three-mesh-bvh
 * surface intersection, then containment (a vertex of one inside the other by ray parity,
 * so a small part inside a hollow part's cavity is fine), then the closest distance.
 */
import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Ray, Triangle, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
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

interface Baked { key: string; geom: BufferGeometry; other: BufferGeometry; bvh: MeshBVH; min: Vec3; max: Vec3; probe: Vec3 }
const cache = new Map<string, Baked>();
const IDENTITY = new Matrix4();
/** Gaps within 1 µm of the spacing count as kept (float32 world positions). */
const TOLERANCE = 1e-3;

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
  // A second, BVH-free geometry over the same buffers is what other BVHs test against: building a
  // BVH on a geometry changes how three-mesh-bvh 0.10 treats it as the "other" one.
  const other = new BufferGeometry();
  other.setAttribute('position', new BufferAttribute(w, 3));
  other.setIndex(new BufferAttribute(mesh.indices, 1));
  const b: Baked = { key, geom, other, bvh, min, max, probe: [w[0], w[1], w[2]] };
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
      // query with the BVH of the larger mesh, iterate the smaller one
      const [big, small] = a.b.other.index!.count >= b.b.other.index!.count ? [a, b] : [b, a];
      if (big.b.bvh.intersectsGeometry(small.b.other, IDENTITY) || inside(a.b, b.b.probe) || inside(b.b, a.b.probe)) {
        // overlap: point at the centre of the shared box
        const c: Vec3 = [0, 1, 2].map((r) => (Math.max(a.b.min[r], b.b.min[r]) + Math.min(a.b.max[r], b.b.max[r])) / 2) as Vec3;
        pairs.push({ a: a.item.id, b: b.item.id, kind: 'collision', distance: 0, point: c });
        continue;
      }
      if (spacing <= 0) continue;
      const near = closest(big.b, small.b, spacing);
      if (near && near.distance < spacing - TOLERANCE) pairs.push({ a: a.item.id, b: b.item.id, kind: 'spacing', distance: near.distance, point: near.point });
    }
  }
  return { pairs, checkedPairs: checked, ms: performance.now() - t0 };
}

/**
 * Closest distance between two baked copies, if below `limit`: every triangle of `small` near
 * `big`'s box is tested against the BVH of `big` (own triangle-triangle distance; three-mesh-bvh
 * 0.10's closestPointToGeometry returned 0 for copies exactly 3 mm apart, measured).
 */
function closest(big: Baked, small: Baked, limit: number): { distance: number; point: Vec3 } | undefined {
  const p = small.other.attributes.position.array as Float32Array, ix = small.other.index!.array as Uint32Array;
  const bigBox = new Box3(new Vector3(...big.min), new Vector3(...big.max)).expandByScalar(limit);
  const tri = new Triangle(new Vector3(), new Vector3(), new Vector3());
  const box = new Box3(), grown = new Box3();
  const pa = new Vector3(), pb = new Vector3(), bestA = new Vector3(), bestB = new Vector3();
  let best = limit;
  for (let t = 0; t < ix.length && best > 0; t += 3) {
    tri.a.fromArray(p, ix[t] * 3); tri.b.fromArray(p, ix[t + 1] * 3); tri.c.fromArray(p, ix[t + 2] * 3);
    box.makeEmpty().expandByPoint(tri.a).expandByPoint(tri.b).expandByPoint(tri.c);
    if (!box.intersectsBox(bigBox)) continue;
    big.bvh.shapecast({
      intersectsBounds: (b) => { grown.copy(box).expandByScalar(best); return b.intersectsBox(grown); },
      intersectsTriangle: (other) => {
        const d = triangleDistance(tri, other, pa, pb);
        if (d < best) { best = d; bestA.copy(pa); bestB.copy(pb); }
        return best === 0;
      },
    });
  }
  return best < limit ? { distance: best, point: [(bestA.x + bestB.x) / 2, (bestA.y + bestB.y) / 2, (bestA.z + bestB.z) / 2] } : undefined;
}

const sv = new Vector3(), sw = new Vector3(), q1 = new Vector3(), q2 = new Vector3(), d1 = new Vector3(), d2 = new Vector3(), r = new Vector3();
/** Distance between segments p1-p2 and p3-p4 (closest points into a, b). */
function segmentDistance(p1: Vector3, p2: Vector3, p3: Vector3, p4: Vector3, a: Vector3, b: Vector3): number {
  d1.subVectors(p2, p1); d2.subVectors(p4, p3); r.subVectors(p1, p3);
  const A = d1.dot(d1), E = d2.dot(d2), F = d2.dot(r);
  let s = 0, t = 0;
  if (A <= 1e-12 && E <= 1e-12) { s = t = 0; }
  else if (A <= 1e-12) { s = 0; t = Math.min(1, Math.max(0, F / E)); }
  else {
    const C = d1.dot(r);
    if (E <= 1e-12) { t = 0; s = Math.min(1, Math.max(0, -C / A)); }
    else {
      const B = d1.dot(d2), den = A * E - B * B;
      s = den > 1e-12 ? Math.min(1, Math.max(0, (B * F - C * E) / den)) : 0;
      t = (B * s + F) / E;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -C / A)); }
      else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (B - C) / A)); }
    }
  }
  a.copy(p1).addScaledVector(d1, s); b.copy(p3).addScaledVector(d2, t);
  return a.distanceTo(b);
}

/** Distance between two non-intersecting triangles: vertex-face and edge-edge cases. */
function triangleDistance(t1: Triangle, t2: Triangle, a: Vector3, b: Vector3): number {
  let best = Infinity;
  const v1 = [t1.a, t1.b, t1.c], v2 = [t2.a, t2.b, t2.c];
  for (const v of v2) { t1.closestPointToPoint(v, sv); const d = sv.distanceTo(v); if (d < best) { best = d; a.copy(sv); b.copy(v); } }
  for (const v of v1) { t2.closestPointToPoint(v, sw); const d = sw.distanceTo(v); if (d < best) { best = d; a.copy(v); b.copy(sw); } }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const d = segmentDistance(v1[i], v1[(i + 1) % 3], v2[j], v2[(j + 1) % 3], q1, q2);
    if (d < best) { best = d; a.copy(q1); b.copy(q2); }
  }
  return best;
}

export interface CrossSections { step: number; areas: Float32Array } // mm per slice, mm² per slice (slice k at z = (k + 0.5) · step)

/**
 * Part cross-section area per height for the whole build: for each slice plane, every triangle
 * that crosses it adds its segment's shoelace term (segments oriented by the outward normal),
 * which sums to the enclosed area of closed meshes. Uses the baked copies from the last check.
 */
export function crossSections(items: PlacementItem[], step: number, getMesh: (meshId: string) => Mesh | undefined): CrossSections {
  let top = 0;
  const baked = items.flatMap((item) => { const m = getMesh(item.meshId); if (!m) return []; const b = bake(item, m); top = Math.max(top, b.max[2]); return [b]; });
  const n = Math.max(1, Math.ceil(top / step));
  const areas = new Float64Array(n);
  const z = [0, 0, 0], x = [0, 0, 0], y = [0, 0, 0];
  for (const b of baked) {
    const p = b.other.attributes.position.array as Float32Array, ix = b.other.index!.array as Uint32Array;
    for (let t = 0; t < ix.length; t += 3) {
      for (let k = 0; k < 3; k++) { const v = ix[t + k] * 3; x[k] = p[v]; y[k] = p[v + 1]; z[k] = p[v + 2]; }
      const lo = Math.min(z[0], z[1], z[2]), hi = Math.max(z[0], z[1], z[2]);
      if (hi <= 0 || hi - lo < 1e-9) continue;
      // outward normal (xy part) decides the segment direction
      const ux = x[1] - x[0], uy = y[1] - y[0], uz = z[1] - z[0], vx = x[2] - x[0], vy = y[2] - y[0], vz = z[2] - z[0];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz;
      const k0 = Math.max(0, Math.ceil(lo / step - 0.5)), k1 = Math.min(n - 1, Math.floor(hi / step - 0.5));
      for (let k = k0; k <= k1; k++) {
        const h = (k + 0.5) * step;
        let m = 0; const sx = [0, 0], sy = [0, 0];
        for (let e = 0; e < 3 && m < 2; e++) {
          const a = e, c = (e + 1) % 3;
          if ((z[a] - h) * (z[c] - h) < 0 || (z[a] === h && z[c] !== h)) {
            const f = (h - z[a]) / (z[c] - z[a]);
            sx[m] = x[a] + f * (x[c] - x[a]); sy[m] = y[a] + f * (y[c] - y[a]); m++;
          }
        }
        if (m < 2) continue;
        // tangent (-ny, nx) keeps the solid on the left: counter-clockwise outer boundary
        const dx = sx[1] - sx[0], dy = sy[1] - sy[0];
        const [px, py, qx, qy] = dx * -ny + dy * nx >= 0 ? [sx[0], sy[0], sx[1], sy[1]] : [sx[1], sy[1], sx[0], sy[0]];
        areas[k] += (px * qy - qx * py) / 2;
      }
    }
  }
  return { step, areas: Float32Array.from(areas, (a) => Math.max(0, a)) };
}

/** Tests: forget cached BVHs. */
export const clearPlacementCache = () => cache.clear();
