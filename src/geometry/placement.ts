/**
 * Placement check: which placed copies touch, overlap or sit closer than a minimum spacing.
 * Runs in the geometry worker. Each MESH gets one BVH in its own coordinates, shared by every
 * copy; a copy only stores its transform, the inverse and its exact world box. So 200 copies of
 * a 1M-triangle part cost one BVH, not 200 world-baked meshes, and moving a copy rebuilds nothing.
 *
 * Broad phase: world boxes grown by the spacing, sweep along X. Narrow phase: three-mesh-bvh
 * surface intersection (the other copy mapped into this mesh's space), then containment (a vertex
 * of one inside the other by ray parity, so a small part inside a hollow part's cavity is fine),
 * then the closest distance, always measured in world millimetres.
 */
import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Ray, Triangle, Vector3 } from 'three';
import { MeshBVH, type ExtendedTriangle } from 'three-mesh-bvh';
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

/** One per mesh, in mesh coordinates. */
interface Shared { mesh: Mesh; geom: BufferGeometry; bvh: MeshBVH }
/** One per copy: no geometry, only where it is. */
interface Placed { key: string; shared: Shared; m: Matrix4; inv: Matrix4; minScale: number; min: Vec3; max: Vec3; probe: Vec3 }
const shared = new Map<string, Shared>();   // by meshId
const placed = new Map<string, Placed>();   // by instance id
/** Gaps within 1 µm of the spacing count as kept (float32 world positions). */
const TOLERANCE = 1e-3;

function sharedFor(meshId: string, mesh: Mesh): Shared {
  const hit = shared.get(meshId);
  if (hit && hit.mesh === mesh) return hit;
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  geom.setIndex(new BufferAttribute(mesh.indices, 1));
  const bvh = new MeshBVH(geom, { indirect: true });
  const s: Shared = { mesh, geom, bvh };
  shared.set(meshId, s);
  return s;
}

/** Smallest singular value of the matrix's linear part: how much it can shrink a length. */
export function minScaleOf(m: ArrayLike<number>): number {
  // eigenvalues of the symmetric AᵀA (closed form), A = columns 0..2
  const c = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]];
  const g = (i: number, j: number) => c[i][0] * c[j][0] + c[i][1] * c[j][1] + c[i][2] * c[j][2];
  const a = g(0, 0), b = g(1, 1), d = g(2, 2), e = g(0, 1), f = g(1, 2), h = g(0, 2);
  const p1 = e * e + f * f + h * h;
  let low: number;
  if (p1 < 1e-18) low = Math.min(a, b, d);
  else {
    const q = (a + b + d) / 3;
    const p2 = (a - q) ** 2 + (b - q) ** 2 + (d - q) ** 2 + 2 * p1;
    const p = Math.sqrt(p2 / 6);
    const B = [[(a - q) / p, e / p, h / p], [e / p, (b - q) / p, f / p], [h / p, f / p, (d - q) / p]];
    const r = (B[0][0] * (B[1][1] * B[2][2] - B[1][2] * B[2][1]) - B[0][1] * (B[1][0] * B[2][2] - B[1][2] * B[2][0]) + B[0][2] * (B[1][0] * B[2][1] - B[1][1] * B[2][0])) / 2;
    const phi = Math.acos(Math.min(1, Math.max(-1, r))) / 3;
    low = q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3);
  }
  return Math.sqrt(Math.max(0, low));
}

function place(item: PlacementItem, mesh: Mesh): Placed {
  const key = `${item.meshId}|${item.matrix.map((v) => v.toFixed(5)).join(',')}`;
  const s = sharedFor(item.meshId, mesh);
  const hit = placed.get(item.id);
  if (hit && hit.key === key && hit.shared === s) return hit;
  // exact world box: one pass over the vertices, nothing allocated per vertex
  const m = item.matrix, p = mesh.positions, n = p.length / 3;
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < n; k++) {
    const x = p[k * 3], y = p[k * 3 + 1], z = p[k * 3 + 2];
    for (let r = 0; r < 3; r++) {
      const v = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
      if (v < min[r]) min[r] = v;
      if (v > max[r]) max[r] = v;
    }
  }
  const M = new Matrix4().fromArray(m);
  const probe = new Vector3(p[0], p[1], p[2]).applyMatrix4(M);
  const c: Placed = { key, shared: s, m: M, inv: M.clone().invert(), minScale: minScaleOf(m), min, max, probe: [probe.x, probe.y, probe.z] };
  placed.set(item.id, c);
  return c;
}

/** Is world point `p` inside the closed surface of copy `b`? Ray parity, in b's mesh space (affine maps keep parity). */
function inside(b: Placed, p: Vec3): boolean {
  if (p[0] < b.min[0] || p[1] < b.min[1] || p[2] < b.min[2] || p[0] > b.max[0] || p[1] > b.max[1] || p[2] > b.max[2]) return false;
  const origin = new Vector3(...p).applyMatrix4(b.inv);
  const dir = new Vector3(0.5773, 0.5774, 0.5775).transformDirection(b.inv);
  return b.shared.bvh.raycast(new Ray(origin, dir), DoubleSide).length % 2 === 1;
}

export function checkPlacement(items: PlacementItem[], spacing: number, getMesh: (meshId: string) => Mesh | undefined, signal?: { aborted: boolean }): PlacementReport {
  const t0 = performance.now();
  prune(items);
  const copies: { item: PlacementItem; b: Placed }[] = [];
  for (const item of items) {
    const mesh = getMesh(item.meshId);
    if (mesh) copies.push({ item, b: place(item, mesh) });
  }
  const order = copies.map((_, k) => k).sort((a, c) => copies[a].b.min[0] - copies[c].b.min[0]);
  const pairs: PlacementPair[] = [];
  const toBig = new Matrix4();
  let checked = 0;
  for (let x = 0; x < order.length; x++) {
    if (signal?.aborted) break;
    const A = copies[order[x]];
    for (let y = x + 1; y < order.length; y++) {
      const B = copies[order[y]];
      if (B.b.min[0] > A.b.max[0] + spacing) break; // sweep: nothing further along X can be near
      if (B.b.min[1] > A.b.max[1] + spacing || A.b.min[1] > B.b.max[1] + spacing) continue;
      if (B.b.min[2] > A.b.max[2] + spacing || A.b.min[2] > B.b.max[2] + spacing) continue;
      checked++;
      const [a, b] = A.item.id < B.item.id ? [A, B] : [B, A];
      // query with the BVH of the larger mesh, iterate the smaller one
      const [big, small] = a.b.shared.mesh.indices.length >= b.b.shared.mesh.indices.length ? [a, b] : [b, a];
      toBig.multiplyMatrices(big.b.inv, small.b.m); // small's mesh space → big's mesh space
      if (surfacesIntersect(big.b, small.b, toBig) || inside(a.b, b.b.probe) || inside(b.b, a.b.probe)) {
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
 * Do the two surfaces cross? Both BVHs are walked together (bvhcast), so only node pairs whose
 * boxes overlap reach the triangle test. `intersectsGeometry` with a BVH-less geometry tested every
 * triangle of one copy against the other's tree: 97% of a 112 s check on three 0.35M-triangle
 * copies (profiled); this is the same test with the cost following the overlap region.
 */
function surfacesIntersect(big: Placed, small: Placed, smallToBig: Matrix4): boolean {
  // three-mesh-bvh 0.10 accepts `intersectsTriangles` at runtime; its typings list only `intersectsRanges`
  const callbacks: { intersectsTriangles: (t1: ExtendedTriangle, t2: ExtendedTriangle) => boolean } = { intersectsTriangles: (t1, t2) => t1.intersectsTriangle(t2) };
  return big.shared.bvh.bvhcast(small.shared.bvh, smallToBig, callbacks as unknown as Parameters<MeshBVH['bvhcast']>[2]);
}

/** Distance between two boxes (0 when they touch or overlap). */
function boxDistance(a: Box3, b: Box3): number {
  const dx = Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x);
  const dy = Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y);
  const dz = Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Forget copies that are gone, and meshes no copy uses. */
function prune(items: PlacementItem[]) {
  const live = new Set(items.map((i) => i.id)), meshes = new Set(items.map((i) => i.meshId));
  for (const id of placed.keys()) if (!live.has(id)) placed.delete(id);
  for (const id of shared.keys()) if (!meshes.has(id)) shared.delete(id);
}

/**
 * Closest world distance between two copies, if below `limit`. Two levels of pruning:
 * 1. `small`'s BVH is walked top-down; a node is opened only if some triangle of `big` lies
 *    within the current best distance of the node's box (exact box-triangle test in big's BVH,
 *    box grown conservatively by best / small's smallest scale). Regions of `small` that are far
 *    from big's surface (most of a nested neighbour) are dropped high in the tree.
 * 2. For each surviving triangle of `small`, big's BVH yields the candidates within best, and our
 *    own triangle-triangle distance measures them in world millimetres (three-mesh-bvh 0.10's
 *    closestPointToGeometry returned 0 for copies exactly 3 mm apart, measured).
 * Cost follows the area where the two surfaces come close, not the triangle count.
 */
function closest(big: Placed, small: Placed, limit: number): { distance: number; point: Vec3 } | undefined {
  const tri = new Triangle(new Vector3(), new Vector3(), new Vector3());     // small, world
  const local = new Triangle(new Vector3(), new Vector3(), new Vector3());   // small, big's space
  const cand = new Triangle(new Vector3(), new Vector3(), new Vector3());    // big, world
  const box = new Box3(), nodeBox = new Box3();
  const pa = new Vector3(), pb = new Vector3(), bestA = new Vector3(), bestB = new Vector3();
  const smallToBig = new Matrix4().multiplyMatrices(big.inv, small.m);
  // a world length L is at least L / maxStretch in a mesh's space; grow local boxes by best / minScale
  const bigScale = Math.max(big.minScale, 1e-9), toSmallLocal = 1 / Math.max(small.minScale, 1e-9);
  let best = limit;
  small.shared.bvh.shapecast({
    intersectsBounds: (b) => {
      if (best === 0) return false;
      nodeBox.copy(b).expandByScalar(best * toSmallLocal);
      return big.shared.bvh.intersectsBox(nodeBox, smallToBig);
    },
    intersectsTriangle: (s) => {
      tri.a.copy(s.a).applyMatrix4(small.m); tri.b.copy(s.b).applyMatrix4(small.m); tri.c.copy(s.c).applyMatrix4(small.m);
      local.a.copy(s.a).applyMatrix4(smallToBig); local.b.copy(s.b).applyMatrix4(smallToBig); local.c.copy(s.c).applyMatrix4(smallToBig);
      box.makeEmpty().expandByPoint(local.a).expandByPoint(local.b).expandByPoint(local.c);
      big.shared.bvh.shapecast({
        // closest nodes first, and a node only if it could hold something strictly closer than
        // `best` (box-to-box distance, a lower bound): flat faces facing each other no longer pull
        // in every neighbour within `best` sideways
        boundsTraverseOrder: (o) => boxDistance(o, box),
        intersectsBounds: (o, _leaf, score) => (score ?? boxDistance(o, box)) * bigScale < best,
        intersectsTriangle: (other) => {
          cand.a.copy(other.a).applyMatrix4(big.m); cand.b.copy(other.b).applyMatrix4(big.m); cand.c.copy(other.c).applyMatrix4(big.m);
          const d = triangleDistance(tri, cand, pa, pb);
          if (d < best) { best = d; bestA.copy(pa); bestB.copy(pb); }
          return best === 0;
        },
      });
      return best === 0;
    },
  });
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
 * which sums to the enclosed area of closed meshes. Vertices are moved to world space on the fly.
 */
export function crossSections(items: PlacementItem[], step: number, getMesh: (meshId: string) => Mesh | undefined): CrossSections {
  let top = 0;
  const copies = items.flatMap((item) => { const m = getMesh(item.meshId); if (!m) return []; const b = place(item, m); top = Math.max(top, b.max[2]); return [{ m: item.matrix, mesh: m }]; });
  const n = Math.max(1, Math.ceil(top / step));
  const areas = new Float64Array(n);
  const z = [0, 0, 0], x = [0, 0, 0], y = [0, 0, 0];
  for (const { m, mesh } of copies) {
    const p = mesh.positions, ix = mesh.indices;
    for (let t = 0; t < ix.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const v = ix[t + k] * 3, px = p[v], py = p[v + 1], pz = p[v + 2];
        x[k] = m[0] * px + m[4] * py + m[8] * pz + m[12];
        y[k] = m[1] * px + m[5] * py + m[9] * pz + m[13];
        z[k] = m[2] * px + m[6] * py + m[10] * pz + m[14];
      }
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
export const clearPlacementCache = () => { shared.clear(); placed.clear(); };
/** Tests: how many BVHs and placed copies are held. */
export const placementCacheStats = () => ({ meshes: shared.size, copies: placed.size });
