/**
 * 3D nesting, first heuristic: "drop" placement on a voxel heightmap.
 *
 * Each part orientation is reduced to a per-column bottom/top profile on an
 * XY grid. Parts are placed one by one (largest first) at the position and
 * orientation that gives the lowest top, resting on what is already placed.
 * Parts can interlock sideways (an L-bracket's empty corner stays free), but
 * nothing is placed underneath an overhang. Spacing is applied by dilating
 * the incoming part's profile.
 *
 * Runs in a worker in the app; pure functions, no DOM.
 */
import type { Mesh } from '../geometry/mesh';

export interface NestPart { id: string; mesh: Mesh; volume: number; quantity: number }
export interface NestOptions {
  volume: { x: number; y: number; z: number }; // build volume, mm
  voxel: number; // grid size, mm
  spacing: number; // minimum part-to-part distance, mm
  wallMargin: number; // distance to the build volume walls, mm
  rotations: 'all' | 'z-only' | 'none'; // 12 axis-aligned orientations, yaw 0/90 only, or as given
  /** XY of the volume's min corner (default: centred on the origin) */
  origin?: [number, number];
  /** meshes already in place (world coordinates): their columns are blocked up to their top */
  fixed?: Mesh[];
  /** stop early (checked between parts) */
  shouldStop?: () => boolean;
  stride?: number; // candidate step in cells (default 2)
  order?: 'volume' | 'height' | 'footprint';
}
export interface Placement { partId: string; matrix: number[]; orientation: number }
export interface NestResult {
  placements: Placement[];
  unplaced: string[];
  buildHeight: number; // mm
  density: number; // part volume / (x * y * buildHeight)
  ms: number;
}

type M3 = [number, number, number, number, number, number, number, number, number]; // row-major

const ORIENTATIONS: M3[] = (() => {
  const ups: M3[] = [
    [1, 0, 0, 0, 1, 0, 0, 0, 1], // +Z up
    [1, 0, 0, 0, -1, 0, 0, 0, -1], // -Z up
    [0, 0, -1, 0, 1, 0, 1, 0, 0], // +X up
    [0, 0, 1, 0, 1, 0, -1, 0, 0], // -X up
    [1, 0, 0, 0, 0, -1, 0, 1, 0], // +Y up
    [1, 0, 0, 0, 0, 1, 0, -1, 0], // -Y up
  ];
  const yaw90: M3 = [0, -1, 0, 1, 0, 0, 0, 0, 1];
  const mul = (a: M3, b: M3): M3 => {
    const r = new Array(9).fill(0) as M3;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
    return r;
  };
  return ups.flatMap((u) => [u, mul(yaw90, u)]);
})();

interface Profile {
  orientation: number;
  ni: number; nj: number; height: number;
  rmin: [number, number, number];
  /** dilated footprint: cell offsets + lowest bottom (incl. spacing) */
  di: Int16Array; dj: Int16Array; bot: Float32Array;
  /** true footprint: cell offsets + top */
  ti: Int16Array; tj: Int16Array; top: Float32Array;
}

function buildProfile(mesh: Mesh, o: number, v: number, spacing: number): Profile {
  const R = ORIENTATIONS[o];
  const p = mesh.positions, ix = mesh.indices;
  const n = p.length / 3;
  const rp = new Float32Array(p.length);
  const rmin: [number, number, number] = [Infinity, Infinity, Infinity];
  const rmax = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < n; k++) {
    const x = p[k * 3], y = p[k * 3 + 1], z = p[k * 3 + 2];
    for (let r = 0; r < 3; r++) {
      const val = R[r * 3] * x + R[r * 3 + 1] * y + R[r * 3 + 2] * z;
      rp[k * 3 + r] = val;
      if (val < rmin[r]) rmin[r] = val;
      if (val > rmax[r]) rmax[r] = val;
    }
  }
  const ni = Math.floor((rmax[0] - rmin[0]) / v) + 1, nj = Math.floor((rmax[1] - rmin[1]) / v) + 1;
  const bot = new Float32Array(ni * nj).fill(Infinity), top = new Float32Array(ni * nj).fill(-Infinity);
  const step = v / 2;
  // sample every triangle densely enough to hit every column it crosses
  for (let t = 0; t < ix.length / 3; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
    const lab = Math.hypot(rp[b] - rp[a], rp[b + 1] - rp[a + 1]);
    const lac = Math.hypot(rp[c] - rp[a], rp[c + 1] - rp[a + 1]);
    const lbc = Math.hypot(rp[c] - rp[b], rp[c + 1] - rp[b + 1]);
    const s = Math.max(1, Math.ceil(Math.max(lab, lac, lbc) / step));
    for (let u = 0; u <= s; u++) for (let w = 0; w <= s - u; w++) {
      const l1 = u / s, l2 = w / s, l0 = 1 - l1 - l2;
      const x = l0 * rp[a] + l1 * rp[b] + l2 * rp[c] - rmin[0];
      const y = l0 * rp[a + 1] + l1 * rp[b + 1] + l2 * rp[c + 1] - rmin[1];
      const z = l0 * rp[a + 2] + l1 * rp[b + 2] + l2 * rp[c + 2] - rmin[2];
      const cell = Math.min(ni - 1, Math.floor(x / v)) * nj + Math.min(nj - 1, Math.floor(y / v));
      if (z < bot[cell]) bot[cell] = z;
      if (z > top[cell]) top[cell] = z;
    }
  }
  // dilate by spacing (square neighbourhood, conservative)
  const r = Math.ceil(spacing / v);
  const di: number[] = [], dj: number[] = [], db: number[] = [];
  for (let i = -r; i < ni + r; i++) for (let j = -r; j < nj + r; j++) {
    let m = Infinity;
    for (let a = Math.max(0, i - r); a <= Math.min(ni - 1, i + r); a++)
      for (let b = Math.max(0, j - r); b <= Math.min(nj - 1, j + r); b++) if (bot[a * nj + b] < m) m = bot[a * nj + b];
    if (m < Infinity) { di.push(i); dj.push(j); db.push(m - spacing); }
  }
  const ti: number[] = [], tj: number[] = [], tt: number[] = [];
  for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) if (top[i * nj + j] > -Infinity) { ti.push(i); tj.push(j); tt.push(top[i * nj + j]); }
  return {
    orientation: o, ni, nj, height: rmax[2] - rmin[2], rmin,
    di: Int16Array.from(di), dj: Int16Array.from(dj), bot: Float32Array.from(db),
    ti: Int16Array.from(ti), tj: Int16Array.from(tj), top: Float32Array.from(tt),
  };
}

export function nest(parts: NestPart[], opt: NestOptions): NestResult {
  const t0 = performance.now();
  const v = opt.voxel, stride = opt.stride ?? 2;
  const margin = Math.ceil(opt.wallMargin / v);
  const GX = Math.floor(opt.volume.x / v), GY = Math.floor(opt.volume.y / v);
  const sky = new Float32Array(GX * GY); // current top surface per column
  const orients = opt.rotations === 'all' ? ORIENTATIONS.map((_, i) => i) : opt.rotations === 'z-only' ? [0, 1] : [0];
  const ox = opt.origin?.[0] ?? -opt.volume.x / 2, oy = opt.origin?.[1] ?? -opt.volume.y / 2;
  for (const m of opt.fixed ?? []) blockColumns(sky, GX, GY, v, ox, oy, m);

  const profiles = new Map<string, Profile[]>();
  for (const part of parts) {
    const ps = orients.map((o) => buildProfile(part.mesh, o, v, opt.spacing));
    // drop orientations that duplicate another one's footprint size and height
    const seen = new Set<string>();
    profiles.set(part.id, ps.filter((p) => {
      const k = `${p.ni}x${p.nj}x${p.height.toFixed(1)}x${p.ti.length}`;
      if (seen.has(k)) return false;
      seen.add(k); return true;
    }));
  }

  const queue: NestPart[] = [];
  for (const p of parts) for (let q = 0; q < p.quantity; q++) queue.push(p);
  const key = (p: NestPart) => {
    const pr = profiles.get(p.id)![0];
    if (opt.order === 'height') return pr.height;
    if (opt.order === 'footprint') return pr.ti.length;
    return p.volume;
  };
  queue.sort((a, b) => key(b) - key(a));

  const placements: Placement[] = [];
  const unplaced: string[] = [];
  let placedVolume = 0;

  for (let q = 0; q < queue.length; q++) {
    const part = queue[q];
    if (opt.shouldStop?.()) { for (let r = q; r < queue.length; r++) unplaced.push(queue[r].id); break; }
    let best: { z: number; score: number; i: number; j: number; pr: Profile } | null = null;
    for (const pr of profiles.get(part.id)!) {
      const r = Math.ceil(opt.spacing / v);
      for (let i = margin + r; i + pr.ni + r <= GX - margin; i += stride) {
        for (let j = margin + r; j + pr.nj + r <= GY - margin; j += stride) {
          let z = 0;
          for (let k = 0; k < pr.di.length; k++) {
            const ci = i + pr.di[k], cj = j + pr.dj[k];
            const need = sky[ci * GY + cj] - pr.bot[k];
            if (need > z) z = need;
          }
          const topZ = z + pr.height;
          if (topZ > opt.volume.z - opt.wallMargin) continue;
          const score = topZ + (i + j) * 1e-4; // lowest top, then towards the back corner
          if (!best || score < best.score) best = { z, score, i, j, pr };
        }
      }
    }
    if (!best) { unplaced.push(part.id); continue; }
    const { z, i, j, pr } = best;
    for (let k = 0; k < pr.ti.length; k++) {
      const c = (i + pr.ti[k]) * GY + (j + pr.tj[k]);
      const t = z + pr.top[k];
      if (t > sky[c]) sky[c] = t;
    }
    const R = ORIENTATIONS[pr.orientation];
    const tx = ox + i * v - pr.rmin[0];
    const ty = oy + j * v - pr.rmin[1];
    const tz = z - pr.rmin[2];
    // column-major 4x4
    placements.push({
      partId: part.id, orientation: pr.orientation,
      matrix: [R[0], R[3], R[6], 0, R[1], R[4], R[7], 0, R[2], R[5], R[8], 0, tx, ty, tz, 1],
    });
    placedVolume += part.volume;
  }

  let buildHeight = 0;
  for (let c = 0; c < sky.length; c++) if (sky[c] > buildHeight) buildHeight = sky[c];
  return {
    placements, unplaced, buildHeight,
    density: placedVolume / (opt.volume.x * opt.volume.y * Math.max(buildHeight, 1e-6)),
    ms: performance.now() - t0,
  };
}

/** Raise the sky over every column a world-space mesh covers to the mesh's top there (conservative: nothing goes under it). */
function blockColumns(sky: Float32Array, GX: number, GY: number, v: number, ox: number, oy: number, mesh: Mesh) {
  const p = mesh.positions, ix = mesh.indices;
  const step = v / 2;
  for (let t = 0; t < ix.length / 3; t++) {
    const a = ix[t * 3] * 3, b = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
    const l = Math.max(Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1]), Math.hypot(p[c] - p[a], p[c + 1] - p[a + 1]), Math.hypot(p[c] - p[b], p[c + 1] - p[b + 1]));
    const s = Math.max(1, Math.ceil(l / step));
    for (let u = 0; u <= s; u++) for (let w = 0; w <= s - u; w++) {
      const l1 = u / s, l2 = w / s, l0 = 1 - l1 - l2;
      const i = Math.floor((l0 * p[a] + l1 * p[b] + l2 * p[c] - ox) / v);
      const j = Math.floor((l0 * p[a + 1] + l1 * p[b + 1] + l2 * p[c + 1] - oy) / v);
      if (i < 0 || j < 0 || i >= GX || j >= GY) continue;
      const z = l0 * p[a + 2] + l1 * p[b + 2] + l2 * p[c + 2];
      if (z > sky[i * GY + j]) sky[i * GY + j] = z;
    }
  }
}
