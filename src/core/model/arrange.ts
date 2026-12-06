import type { Box } from './bounds';
import type { Vec3 } from './types';

/**
 * First placement for newly imported parts: each footprint goes to the first free
 * spot on the plate (scanning rows from the front-left corner, 5 mm steps), clear of
 * existing parts by `gap`. Not nesting (that is a command of its own), just a tidy,
 * non-overlapping start. Parts that do not fit go in a row in front of the plate.
 * Returns the XY centre for each footprint. With `near` (XY per footprint), a footprint takes the free spot closest to
 * that point instead of the first one: a duplicate lands next to its original, not in the first gap between others.
 */
export function placeOnPlate(footprints: { x: number; y: number }[], area: Box, existing: Box[], gap = 5, margin = 10, step = 5, near?: [number, number][]): Vec3[] {
  const taken = existing.map((b) => ({ x0: b.min[0], y0: b.min[1], x1: b.max[0], y1: b.max[1] }));
  const free = (x0: number, y0: number, x1: number, y1: number) => taken.every((r) => x1 + gap <= r.x0 || x0 >= r.x1 + gap || y1 + gap <= r.y0 || y0 >= r.y1 + gap);
  const ax0 = area.min[0] + margin, ay0 = area.min[1] + margin, ax1 = area.max[0] - margin, ay1 = area.max[1] - margin;
  let overflowX = ax0;
  // Big parts first gives a better first layout; results come back in input order.
  const order = footprints.map((_, i) => i).sort((a, b) => footprints[b].x * footprints[b].y - footprints[a].x * footprints[a].y);
  const out: Vec3[] = new Array(footprints.length);
  for (const i of order) {
    const f = footprints[i];
    let spot: Vec3 | undefined;
    const to = near?.[i];
    let best = Infinity;
    for (let y = ay0; y + f.y <= ay1 && (to || !spot); y += step) {
      for (let x = ax0; x + f.x <= ax1; x += step) {
        if (!free(x, y, x + f.x, y + f.y)) continue;
        const c: Vec3 = [x + f.x / 2, y + f.y / 2, 0];
        if (!to) { spot = c; break; }
        const d = (c[0] - to[0]) ** 2 + (c[1] - to[1]) ** 2;
        if (d < best) { best = d; spot = c; }
      }
    }
    if (!spot) { spot = [overflowX + f.x / 2, area.min[1] - gap - margin - f.y / 2, 0]; overflowX += f.x + gap; }
    taken.push({ x0: spot[0] - f.x / 2, y0: spot[1] - f.y / 2, x1: spot[0] + f.x / 2, y1: spot[1] + f.y / 2 });
    out[i] = spot;
  }
  return out;
}
