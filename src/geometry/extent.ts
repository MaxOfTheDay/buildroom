/**
 * The exact extent of a mesh under a turn/scale (the linear part of a copy's transform): its Z range and the
 * convex outline of its vertices seen from above. With a copy's translation added, that answers "does any
 * vertex leave the build volume" exactly, for a box (X/Y/Z ranges) and for a cylinder (furthest outline point
 * from the axis), the same question the part shader answers per pixel. A copy's 8 turned box corners only
 * bound it: a turned or round part looked outside while no surface was. Moving a copy keeps its extent, so
 * it is computed once per mesh and orientation (`extents.ts` caches it).
 */
import type { Vec3 } from '../core/model/types';

export interface Extent {
  /** Z range of the turned vertices (no translation). */
  zMin: number;
  zMax: number;
  /** Convex outline of the turned vertices in XY, counter-clockwise, as x,y pairs. */
  hull: Float64Array;
}

/** The linear part (column-major 3×3) of a 4×4 transform: what changes the extent; translation does not. */
export const linearOf = (m: ArrayLike<number>): number[] => [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];

export function extentOf(positions: ArrayLike<number>, l: ArrayLike<number>): Extent {
  const n = positions.length / 3;
  const xs = new Float64Array(n), ys = new Float64Array(n);
  let zMin = Infinity, zMax = -Infinity;
  for (let v = 0; v < n; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    xs[v] = l[0] * x + l[3] * y + l[6] * z;
    ys[v] = l[1] * x + l[4] * y + l[7] * z;
    const wz = l[2] * x + l[5] * y + l[8] * z;
    if (wz < zMin) zMin = wz;
    if (wz > zMax) zMax = wz;
  }
  return { zMin, zMax, hull: hull2d(xs, ys) };
}

/**
 * Convex hull in 2D (monotone chain). Points strictly inside the octagon of the 8 extreme points are dropped
 * first (Akl–Toussaint), so a dense mesh sorts only its rim.
 */
export function hull2d(xs: Float64Array, ys: Float64Array): Float64Array {
  const n = xs.length;
  if (!n) return new Float64Array(0);
  // extreme points along x, y, x+y, x−y (both ways)
  const ext = [0, 0, 0, 0, 0, 0, 0, 0];
  const best = [xs[0], -xs[0], ys[0], -ys[0], xs[0] + ys[0], -xs[0] - ys[0], xs[0] - ys[0], ys[0] - xs[0]];
  for (let i = 1; i < n; i++) {
    const x = xs[i], y = ys[i];
    if (x > best[0]) { best[0] = x; ext[0] = i; }
    if (-x > best[1]) { best[1] = -x; ext[1] = i; }
    if (y > best[2]) { best[2] = y; ext[2] = i; }
    if (-y > best[3]) { best[3] = -y; ext[3] = i; }
    if (x + y > best[4]) { best[4] = x + y; ext[4] = i; }
    if (-x - y > best[5]) { best[5] = -x - y; ext[5] = i; }
    if (x - y > best[6]) { best[6] = x - y; ext[6] = i; }
    if (y - x > best[7]) { best[7] = y - x; ext[7] = i; }
  }
  // octagon in angular order: +x, +x+y, +y, −x+y, −x, −x−y, −y, +x−y
  const ring = [ext[0], ext[4], ext[2], ext[7], ext[1], ext[5], ext[3], ext[6]];
  const keep: number[] = [];
  for (let i = 0; i < n; i++) if (!strictlyInside(ring, xs, ys, i)) keep.push(i);
  keep.sort((a, b) => xs[a] - xs[b] || ys[a] - ys[b]);
  const cross = (o: number, a: number, b: number) => (xs[a] - xs[o]) * (ys[b] - ys[o]) - (ys[a] - ys[o]) * (xs[b] - xs[o]);
  const lower: number[] = [], upper: number[] = [];
  for (const i of keep) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], i) <= 0) lower.pop();
    lower.push(i);
  }
  for (let k = keep.length - 1; k >= 0; k--) {
    const i = keep[k];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], i) <= 0) upper.pop();
    upper.push(i);
  }
  const idx = lower.slice(0, -1).concat(upper.slice(0, -1));
  if (!idx.length) idx.push(keep[0]);
  const out = new Float64Array(idx.length * 2);
  idx.forEach((i, k) => { out[k * 2] = xs[i]; out[k * 2 + 1] = ys[i]; });
  return out;
}

/** Strictly inside the (convex, counter-clockwise, possibly repeating) ring of point indices. */
function strictlyInside(ring: number[], xs: Float64Array, ys: Float64Array, i: number): boolean {
  let edges = 0;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], b = ring[(k + 1) % ring.length];
    if (a === b || (xs[a] === xs[b] && ys[a] === ys[b])) continue;
    edges++;
    if ((xs[b] - xs[a]) * (ys[i] - ys[a]) - (ys[b] - ys[a]) * (xs[i] - xs[a]) <= 0) return false;
  }
  return edges >= 3;
}

/** World box of a copy from its extent and translation. */
export function extentBox(e: Extent, t: ArrayLike<number>): { min: Vec3; max: Vec3 } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < e.hull.length; k += 2) {
    const x = e.hull[k], y = e.hull[k + 1];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { min: [x0 + t[12], y0 + t[13], e.zMin + t[14]], max: [x1 + t[12], y1 + t[13], e.zMax + t[14]] };
}

/** Largest distance of the copy's outline from a vertical axis at (cx, cy). */
export function extentRadius(e: Extent, t: ArrayLike<number>, cx: number, cy: number): number {
  let r2 = 0;
  for (let k = 0; k < e.hull.length; k += 2) {
    const dx = e.hull[k] + t[12] - cx, dy = e.hull[k + 1] + t[13] - cy;
    if (dx * dx + dy * dy > r2) r2 = dx * dx + dy * dy;
  }
  return Math.sqrt(r2);
}
