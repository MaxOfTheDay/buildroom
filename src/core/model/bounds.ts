import type { Mat4, MeshInfo, Vec3 } from './types';

export interface Box { min: Vec3; max: Vec3 }

/** World-space axis-aligned bounds of a mesh under a transform (8 transformed corners). */
export function worldBounds(local: Box, m: ArrayLike<number>): Box {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let c = 0; c < 8; c++) {
    const x = c & 1 ? local.max[0] : local.min[0], y = c & 2 ? local.max[1] : local.min[1], z = c & 4 ? local.max[2] : local.min[2];
    const p = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
    for (let k = 0; k < 3; k++) { if (p[k] < min[k]) min[k] = p[k]; if (p[k] > max[k]) max[k] = p[k]; }
  }
  return { min, max };
}

export const unionBox = (boxes: Box[]): Box | undefined => boxes.length ? {
  min: [0, 1, 2].map((k) => Math.min(...boxes.map((b) => b.min[k]))) as Vec3,
  max: [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b.max[k]))) as Vec3,
} : undefined;

/** True when the box sticks out of the volume (tolerance in mm). */
export const outside = (b: Box, v: Box, tol = 1e-3) => b.min.some((x, k) => x < v.min[k] - tol) || b.max.some((x, k) => x > v.max[k] + tol);

export const instanceBounds = (info: MeshInfo | undefined, m: Mat4): Box | undefined => (info ? worldBounds(info.bounds, m) : undefined);
