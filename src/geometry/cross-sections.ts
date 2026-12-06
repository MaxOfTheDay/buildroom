/**
 * Part cross-section area per height for the whole build (build-height chart, peak cross-section).
 *
 * For each slice plane, every triangle that crosses it adds its segment's shoelace term (segments
 * oriented by the outward normal), which sums to the enclosed area of closed meshes. A vertex exactly on a
 * plane counts as above it, so every triangle crosses a plane twice or not at all: a ring of vertices at a
 * plane's height (a tube's equator, a CAD face at a round height) no longer drops out of that slice.
 *
 * A slice's area is the mean over its height (the profile integrated over the slice, divided by its
 * thickness), not one sample at its middle: thin plates between two sample heights still count, and the
 * slices add up to the part volume.
 *
 * The slice areas of a copy depend only on its linear part and its Z offset: moving a copy in X/Y
 * changes nothing, and moving it in Z shifts its profile. So each mesh gets one area profile per
 * orientation, sampled finer than the slice step and cached; a copy adds its profile shifted by its
 * Z. Copies that only turn about Z (and scale in X/Y) share one profile scaled by their XY area
 * factor. A 200-copy build of one part rescans no triangles after a move; the old full rescan took
 * seconds and held the geometry worker (architecture review item 1).
 */
import type { Mesh } from './mesh';
import { onForgetMesh } from './mesh-resources';
import type { PlacementItem } from './placement';

/**
 * mm per slice, and the mean part area (mm²) of each slice k, between z = k · step and (k + 1) · step. `groups` splits
 * the same areas by the items' `group` (the part id: the graph draws the selected part's band), one array per group,
 * each as long as `areas`; items without a group count only in `areas`.
 */
export interface CrossSections { step: number; areas: Float32Array; groups?: Record<string, Float32Array> }

/** Profile cells per slice step. Each cell holds the area at its middle height (midpoint rule). */
const FINE = 50;
const CACHE_LIMIT = 256;

/**
 * Area per height of one mesh under one linear map (no translation), in cells of height dz from z0: `areas[i]` is
 * the area at the middle of cell i (z0 + (i + 0.5) · dz), `cum[i]` the integral from z0 to the start of cell i.
 * Midpoints keep a cell's sample off the mesh's bottom and top faces, which would read as empty.
 */
interface Profile { mesh: Mesh; z0: number; dz: number; areas: Float32Array; cum: Float64Array; top: number }
const profiles = new Map<string, Profile>();

const flat = (m: ArrayLike<number>) => Math.abs(m[2]) < 1e-9 && Math.abs(m[6]) < 1e-9 && m[10] > 0;

/** Signed slice areas of `mesh` under the 3×3 linear part of `m` at planes z = z0 + i·dz, i = 0..n−1. */
function sliceAreas(mesh: Mesh, m: ArrayLike<number>, z0: number, dz: number, n: number): Float64Array {
  const areas = new Float64Array(n);
  const p = mesh.positions, ix = mesh.indices;
  const x = [0, 0, 0], y = [0, 0, 0], z = [0, 0, 0], sx = [0, 0], sy = [0, 0];
  for (let t = 0; t < ix.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const v = ix[t + k] * 3, px = p[v], py = p[v + 1], pz = p[v + 2];
      x[k] = m[0] * px + m[4] * py + m[8] * pz;
      y[k] = m[1] * px + m[5] * py + m[9] * pz;
      z[k] = m[2] * px + m[6] * py + m[10] * pz;
    }
    const lo = Math.min(z[0], z[1], z[2]), hi = Math.max(z[0], z[1], z[2]);
    if (hi - lo < 1e-9) continue;
    // outward normal (xy part) decides the segment direction
    const ux = x[1] - x[0], uy = y[1] - y[0], uz = z[1] - z[0], vx = x[2] - x[0], vy = y[2] - y[0], vz = z[2] - z[0];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz;
    const i0 = Math.max(0, Math.ceil((lo - z0) / dz)), i1 = Math.min(n - 1, Math.floor((hi - z0) / dz));
    for (let i = i0; i <= i1; i++) {
      const h = z0 + i * dz;
      let c = 0;
      for (let e = 0; e < 3 && c < 2; e++) {
        const a = e, b = (e + 1) % 3;
        if ((z[a] >= h) !== (z[b] >= h)) { // half-open: a vertex on the plane is above it
          const f = (h - z[a]) / (z[b] - z[a]);
          sx[c] = x[a] + f * (x[b] - x[a]); sy[c] = y[a] + f * (y[b] - y[a]); c++;
        }
      }
      if (c < 2) continue;
      // tangent (-ny, nx) keeps the solid on the left: counter-clockwise outer boundary
      const dx = sx[1] - sx[0], dy = sy[1] - sy[0];
      const fw = dx * -ny + dy * nx >= 0;
      const px = fw ? sx[0] : sx[1], py = fw ? sy[0] : sy[1], qx = fw ? sx[1] : sx[0], qy = fw ? sy[1] : sy[0];
      areas[i] += (px * qy - qx * py) / 2;
    }
  }
  return areas;
}

function zRange(mesh: Mesh, m: ArrayLike<number>): [number, number] {
  const p = mesh.positions;
  let lo = Infinity, hi = -Infinity;
  for (let v = 0; v < p.length; v += 3) {
    const z = m[2] * p[v] + m[6] * p[v + 1] + m[10] * p[v + 2];
    if (z < lo) lo = z; if (z > hi) hi = z;
  }
  return [lo, hi];
}

/** The profile a copy uses, and the factor its areas are multiplied by. */
function profileFor(meshId: string, mesh: Mesh, m: ArrayLike<number>, step: number): { prof: Profile; scale: number } {
  const isFlat = flat(m);
  // flat copies: only the Z scale changes the profile's shape; the XY part scales areas by |det|
  const lin = isFlat ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, m[10]] : [m[0], m[1], m[2], 0, m[4], m[5], m[6], 0, m[8], m[9], m[10]];
  const scale = isFlat ? Math.abs(m[0] * m[5] - m[4] * m[1]) : 1;
  const key = `${meshId}|${step}|${isFlat ? `f${m[10].toFixed(6)}` : lin.map((v) => v.toFixed(6)).join(',')}`;
  const hit = profiles.get(key);
  if (hit && hit.mesh === mesh) return { prof: hit, scale };
  const dz = step / FINE;
  const [lo, hi] = zRange(mesh, lin);
  const z0 = Math.floor(lo / dz) * dz;
  const n = Math.max(1, Math.ceil((hi - z0) / dz));
  const areas = Float32Array.from(sliceAreas(mesh, lin, z0 + dz / 2, dz, n));
  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + areas[i] * dz;
  const prof: Profile = { mesh, z0, dz, areas, cum, top: hi };
  profiles.delete(key);
  profiles.set(key, prof);
  if (profiles.size > CACHE_LIMIT) profiles.delete(profiles.keys().next().value as string);
  return { prof, scale };
}

/** Integral of a profile's area from its start to local height z (each cell's area constant over the cell). */
function integral(p: Profile, z: number): number {
  const n = p.areas.length, f = (z - p.z0) / p.dz;
  if (f <= 0) return 0;
  if (f >= n) return p.cum[n];
  const i = Math.floor(f);
  return p.cum[i] + p.areas[i] * (f - i) * p.dz;
}

export function crossSections(items: PlacementItem[], step: number, getMesh: (meshId: string) => Mesh | undefined): CrossSections {
  pruneCrossSections(getMesh);
  const copies: { prof: Profile; scale: number; tz: number; group?: string }[] = [];
  let top = 0;
  for (const item of items) {
    const mesh = getMesh(item.meshId);
    if (!mesh) continue;
    const c = { ...profileFor(item.meshId, mesh, item.matrix, step), tz: item.matrix[14], group: item.group };
    copies.push(c);
    top = Math.max(top, c.prof.top + c.tz);
  }
  const n = Math.max(1, Math.ceil(top / step));
  const areas = new Float64Array(n);
  const groups = new Map<string, Float64Array>();
  for (const { prof, scale, tz, group } of copies) {
    let g: Float64Array | undefined;
    if (group !== undefined) { g = groups.get(group); if (!g) groups.set(group, g = new Float64Array(n)); }
    const lo = prof.z0 + tz, hi = prof.top + tz;
    const k0 = Math.max(0, Math.floor(lo / step)), k1 = Math.min(n - 1, Math.floor(hi / step));
    for (let k = k0; k <= k1; k++) {
      const a = scale * (integral(prof, (k + 1) * step - tz) - integral(prof, k * step - tz)) / step;
      areas[k] += a;
      if (g) g[k] += a;
    }
  }
  const pos = (a: Float64Array) => Float32Array.from(a, (v) => Math.max(0, v));
  return { step, areas: pos(areas), ...(groups.size ? { groups: Object.fromEntries([...groups].map(([id, a]) => [id, pos(a)])) } : {}) };
}

/** Forget cached profiles of meshes the store no longer holds (or holds as a different mesh). */
export function pruneCrossSections(getMesh: (meshId: string) => Mesh | undefined) {
  for (const [k, p] of profiles) if (getMesh(k.slice(0, k.indexOf('|'))) !== p.mesh) profiles.delete(k);
}
onForgetMesh((meshId) => { for (const k of profiles.keys()) if (k.startsWith(`${meshId}|`)) profiles.delete(k); });
export const crossSectionCacheSize = () => profiles.size;
export const clearCrossSections = () => profiles.clear();

/** Reference: slice every triangle of every copy in world space at `sub` planes per slice and average them (uncached). Tests only. */
export function crossSectionsExact(items: PlacementItem[], step: number, getMesh: (meshId: string) => Mesh | undefined, sub = 20): CrossSections {
  let top = 0;
  const copies = items.flatMap((item) => { const mesh = getMesh(item.meshId); if (!mesh) return []; top = Math.max(top, zRange(mesh, item.matrix)[1] + item.matrix[14]); return [{ m: item.matrix, mesh }]; });
  const n = Math.max(1, Math.ceil(top / step));
  const areas = new Float64Array(n);
  for (const { m, mesh } of copies) {
    const a = sliceAreas(mesh, m, step / sub / 2 - m[14], step / sub, n * sub); // plane j at world z = (j + 0.5)·step/sub
    for (let j = 0; j < n * sub; j++) areas[Math.floor(j / sub)] += a[j] / sub;
  }
  return { step, areas: Float32Array.from(areas, (a) => Math.max(0, a)) };
}
