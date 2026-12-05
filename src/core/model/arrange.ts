import type { Box } from './bounds';
import type { Vec3 } from './types';

/**
 * Simple shelf layout for newly imported parts: rows across X, starting behind
 * whatever is already on the plate. Not nesting (that is a command of its own);
 * just a tidy, non-overlapping first placement. Returns the XY centre for each footprint.
 */
export function shelfLayout(footprints: { x: number; y: number }[], area: Box, existing: Box[], gap = 5, margin = 10): Vec3[] {
  const x0 = area.min[0] + margin, x1 = area.max[0] - margin;
  let y = area.min[1] + margin;
  for (const b of existing) y = Math.max(y, b.max[1] + gap);
  let x = x0, rowDepth = 0;
  return footprints.map((f) => {
    if (x + f.x > x1 && x > x0) { x = x0; y += rowDepth + gap; rowDepth = 0; }
    const c: Vec3 = [x + f.x / 2, y + f.y / 2, 0];
    x += f.x + gap;
    rowDepth = Math.max(rowDepth, f.y);
    return c;
  });
}
