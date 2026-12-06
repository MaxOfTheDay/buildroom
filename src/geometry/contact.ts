/**
 * What touches the plate when a face goes down (Lay flat's hover, docs/design-system.md "Picking in the view").
 * For a face normal `n` in part space the part, turned so `n` points down, rests on the points furthest along `n`.
 * The contact is the triangles facing `n` at that extreme (the flat area that will lie on the plate) plus any
 * vertex there (a part can rest on an edge or a point). The part stays put when its centre of mass, projected
 * along `n`, falls inside the outline of those points; otherwise it would tip.
 *
 * Pure typed-array code, no three: runs on the main thread for small meshes and in the geometry worker for the
 * rest. O(vertices + triangles) per call; callers cache per mesh and normal.
 */
import type { Vec3 } from '../core/model/types';

export interface Contact {
  /** Triangle indices (into the mesh's index buffer) that lie on the plate: the face that goes down. */
  triangles: Uint32Array;
  /** Their area, mm². */
  area: number;
  /** Area of the outline the part stands on (convex hull of every contact point), mm². 0 = an edge or a point. */
  footprint: number;
  /** The centre of mass is over the footprint: the part stays where it is put. */
  stable: boolean;
  /** Whether the hovered triangle itself is part of the contact (false: a recess or a face behind the one that touches). */
  hitInContact?: boolean;
}

/** Triangles within this angle of the normal count as the same face (≈ 1.1°). */
const SAME_FACE = 0.9998;

export function contactRegion(positions: ArrayLike<number>, indices: ArrayLike<number>, normal: Vec3, hitTriangle?: number): Contact {
  const l = Math.hypot(normal[0], normal[1], normal[2]) || 1;
  const nx = normal[0] / l, ny = normal[1] / l, nz = normal[2] / l;
  const nv = positions.length / 3;
  // the plane the part will rest on, and a tolerance that follows the part's size (float meshes are not exact)
  let dMax = -Infinity, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nv; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    const d = x * nx + y * ny + z * nz;
    if (d > dMax) dMax = d;
    if (x < lo[0]) lo[0] = x; if (y < lo[1]) lo[1] = y; if (z < lo[2]) lo[2] = z;
    if (x > hi[0]) hi[0] = x; if (y > hi[1]) hi[1] = y; if (z > hi[2]) hi[2] = z;
  }
  const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const tol = Math.max(0.01, diag * 2e-5);
  const at = (i: number) => positions[i * 3] * nx + positions[i * 3 + 1] * ny + positions[i * 3 + 2] * nz >= dMax - tol;

  // contact triangles, their area; centre of mass from signed tetrahedra (surface centroid for an open mesh)
  const nt = indices.length / 3;
  const tris: number[] = [];
  let area = 0, vol = 0, cx = 0, cy = 0, cz = 0, sa = 0, sx = 0, sy = 0, sz = 0;
  for (let t = 0; t < nt; t++) {
    const a = indices[t * 3] * 3, b = indices[t * 3 + 1] * 3, c = indices[t * 3 + 2] * 3;
    const ax = positions[a], ay = positions[a + 1], az = positions[a + 2];
    const bx = positions[b], by = positions[b + 1], bz = positions[b + 2];
    const qx = positions[c], qy = positions[c + 1], qz = positions[c + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az, wx = qx - ax, wy = qy - ay, wz = qz - az;
    const px = uy * wz - uz * wy, py = uz * wx - ux * wz, pz = ux * wy - uy * wx;
    const len = Math.hypot(px, py, pz);
    const v6 = ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx);
    vol += v6; cx += v6 * (ax + bx + qx); cy += v6 * (ay + by + qy); cz += v6 * (az + bz + qz);
    sa += len; sx += len * (ax + bx + qx); sy += len * (ay + by + qy); sz += len * (az + bz + qz);
    if (len <= 0 || (px * nx + py * ny + pz * nz) / len < SAME_FACE) continue;
    if (!at(indices[t * 3]) || !at(indices[t * 3 + 1]) || !at(indices[t * 3 + 2])) continue;
    tris.push(t);
    area += len / 2;
  }
  const com: Vec3 = Math.abs(vol) > 1e-9 ? [cx / (4 * vol), cy / (4 * vol), cz / (4 * vol)] : sa > 0 ? [sx / (3 * sa), sy / (3 * sa), sz / (3 * sa)] : [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];

  // every point on the plane, in a 2D frame of the plane (u, v ⟂ n)
  const ref = Math.abs(nz) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let ux = ny * ref[2] - nz * ref[1], uy = nz * ref[0] - nx * ref[2], uz = nx * ref[1] - ny * ref[0];
  const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
  const vx = ny * uz - nz * uy, vy = nz * ux - nx * uz, vz = nx * uy - ny * ux;
  const pts: [number, number][] = [];
  for (let i = 0; i < nv; i++) {
    if (!at(i)) continue;
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    pts.push([x * ux + y * uy + z * uz, x * vx + y * vy + z * vz]);
  }
  const hull = hull2d(pts);
  const footprint = polygonArea(hull);
  const m: [number, number] = [com[0] * ux + com[1] * uy + com[2] * uz, com[0] * vx + com[1] * vy + com[2] * vz];
  // inside with a little margin: a centre exactly over an edge tips at the slightest push
  const stable = footprint > tol * tol * 4 && insideConvex(hull, m, Math.min(0.5, Math.sqrt(footprint) * 0.02));
  const triangles = Uint32Array.from(tris);
  return { triangles, area, footprint, stable, hitInContact: hitTriangle === undefined ? undefined : tris.includes(hitTriangle) };
}

/** Convex hull, counter-clockwise (Andrew's monotone chain). */
export function hull2d(pts: [number, number][]): [number, number][] {
  if (pts.length < 3) return pts.slice();
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

function polygonArea(h: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < h.length; i++) { const [x0, y0] = h[i], [x1, y1] = h[(i + 1) % h.length]; a += x0 * y1 - x1 * y0; }
  return Math.abs(a) / 2;
}

/** Point at least `margin` inside a counter-clockwise convex polygon. */
function insideConvex(h: [number, number][], p: [number, number], margin: number): boolean {
  if (h.length < 3) return false;
  for (let i = 0; i < h.length; i++) {
    const [x0, y0] = h[i], [x1, y1] = h[(i + 1) % h.length];
    const ex = x1 - x0, ey = y1 - y0, el = Math.hypot(ex, ey) || 1;
    if ((ex * (p[1] - y0) - ey * (p[0] - x0)) / el < margin) return false;
  }
  return true;
}
