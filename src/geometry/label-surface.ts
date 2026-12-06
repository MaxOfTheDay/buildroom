/**
 * Labels that lie on the surface (labelling review, batch A): the label's frame is tangent to the surface under it
 * (normal averaged over the label's footprint, text level), and the surface under every point of the label is
 * sampled on a grid, so the glyphs can be wrapped onto it like a decal. The same function serves the hover ghost
 * (main thread, coarse grid, probes against the drawn mesh) and the preview and engraving (worker, fine grid, probes
 * against the part's BVH), so what is shown is what is exported. No three or manifold here.
 *
 * Coordinates: label frame u along the text, v up the text, n out of the surface; part space otherwise.
 */
import { strokeWidth, textStrokes, textWidth } from './label-font';

export type Vec = [number, number, number];
/** The surface along a ray from `origin` in direction `dir` (unit): distance to the first face and that face's normal. */
export type SurfaceProbe = (origin: readonly number[], dir: readonly number[]) => { distance: number; normal: readonly number[] } | undefined;

/** Whether the label lies on the surface: `edge` = part of it is off the part or across a step, `bend` = it curves too much. */
export type LabelFit = 'ok' | 'edge' | 'bend';

export interface LabelSurface {
  /** Averaged normal (unit), text direction and up, all tangent to the surface at the label. */
  n: Vec; u: Vec; v: Vec;
  fit: LabelFit;
  /** Where the surface is under label point (x, y) (mm in the label frame): the point on it, in part space. */
  at(x: number, y: number): Vec;
  /** Half the label's width and height including the margin, mm. */
  half: [number, number];
}

const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: readonly number[]): Vec => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a: readonly number[], b: readonly number[]): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Text direction (u) and up (v) for a normal, rotated `deg` about it. On faces turned mostly up or down the text
 * runs along X; elsewhere it stays level (u horizontal) and v is "up" along the surface, so u, v, n are orthonormal
 * on sloped faces too (the old frame kept v = +Z there, which tilted the text into the slope).
 */
export function labelFrame(normal: readonly number[], deg = 0): { u: Vec; v: Vec } {
  const n = unit(normal);
  let u: Vec;
  if (Math.abs(n[2]) > 0.9) {
    // project X onto the face (exact for a level face), mirrored underneath so it reads from below
    const x: Vec = [n[2] > 0 ? 1 : -1, 0, 0];
    u = unit(x.map((c, k) => c - dot(x, n) * n[k]));
  } else u = unit([-n[1], n[0], 0]);
  let v = cross(n, u);
  if (deg) {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    const ru = u.map((x, k) => c * x + s * v[k]) as Vec, rv = v.map((x, k) => -s * u[k] + c * x) as Vec;
    u = ru; v = rv;
  }
  return { u, v };
}

/** Margin around the text, × height (the space the label claims on the surface). */
const PAD = 0.25;
/** Steeper than this between neighbouring samples (rise over run) is a step, not a slope. */
const STEP = 2.75; // ~70°
/** A sample whose face turns more than ~60° from the label's normal means the text would wrap too far. */
const BEND_COS = 0.5;

export interface SurfaceOptions {
  /** Grid spacing, mm (the worker uses a fine one for the engraving, the hover a coarse one). */
  spacing?: number;
  /** Most samples along the text (keeps the hover cheap on long labels). */
  maxColumns?: number;
  /** Lay the label flat on the tangent plane instead of following the surface. */
  flat?: boolean;
  rotation?: number;
  /** How far the surface may be off where the neighbouring samples' slopes put it before it counts as a step, mm. */
  tolerance?: number;
}

/**
 * The surface under a label of `text` at `height` centred on `point`, first seen with normal `normal0` (a face
 * normal at the spot, or a side's axis). Two passes: a coarse one to average the normal over the footprint, then the
 * grid along that normal. Never undefined: when samples miss, the label is flat there and `fit` says `edge`.
 */
export function labelSurface(probe: SurfaceProbe, text: string, height: number, point: readonly number[], normal0: readonly number[], o: SurfaceOptions = {}): LabelSurface {
  const hw = textWidth(text, height) / 2 + height * PAD, hh = height / 2 + height * PAD;
  const reach = Math.min(40, 1 + 0.5 * Math.hypot(hw, hh)); // how far off the surface probes start (covers the sag of a curve)
  const sample = (n: Vec, u: Vec, v: Vec, x: number, y: number) => {
    const org = [0, 1, 2].map((k) => point[k] + u[k] * x + v[k] * y + n[k] * reach);
    const hit = probe(org, [-n[0], -n[1], -n[2]]);
    return hit && { d: hit.distance - reach, normal: hit.normal };
  };
  // 1. average the normal over the footprint (3 × 5 samples), area-free: what the text lies on, not one facet
  let n = unit(normal0);
  {
    const f = labelFrame(n);
    const sum: Vec = [0, 0, 0];
    let hits = 0;
    for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) {
      const s = sample(n, f.u, f.v, (hw * i) / 2, hh * j);
      if (!s) continue;
      const sn = unit(s.normal);
      if (dot(sn, n) <= 0) continue; // a back face (inside of a hole): not the surface the label sits on
      for (let k = 0; k < 3; k++) sum[k] += sn[k];
      hits++;
    }
    if (hits && Math.hypot(...sum) > 1e-6) n = unit(sum);
  }
  const { u, v } = labelFrame(n, o.rotation ?? 0);
  // 2. the grid: distances below the tangent plane through `point`
  const sp = o.spacing ?? height / 2;
  const nx = Math.max(3, Math.min(o.maxColumns ?? 400, Math.ceil((2 * hw) / sp) + 1));
  const ny = Math.max(3, Math.ceil((2 * hh) / sp) + 1);
  const dx = (2 * hw) / (nx - 1), dy = (2 * hh) / (ny - 1);
  const d = new Float64Array(nx * ny);
  const gx = new Float64Array(nx * ny), gy = new Float64Array(nx * ny); // surface slope (rise of d per mm) along u and v
  let fit: LabelFit = 'ok';
  const missing: number[] = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    if (o.flat) { d[k] = 0; continue; }
    const s = sample(n, u, v, -hw + i * dx, -hh + j * dy);
    if (!s) { fit = 'edge'; d[k] = NaN; missing.push(k); continue; }
    d[k] = s.d;
    const m = unit(s.normal), c = dot(m, n);
    if (c > 1e-3) { gx[k] = dot(m, u) / c; gy[k] = dot(m, v) / c; }
    if (c <= 0) fit = 'edge';
    else if (c < BEND_COS && fit === 'ok') fit = 'bend';
  }
  if (!o.flat) {
    // a step between neighbours (a ledge, the rim of a hole) breaks the text: the surface there is not where the
    // slopes at both samples say it should be (or rises steeper than a wall)
    const tol = o.tolerance ?? 0.3;
    const off = (a: number, b: number, h: number, ga: number, gb: number) => Math.abs(d[b] - d[a] - (h * (ga + gb)) / 2) > tol || Math.abs(d[b] - d[a]) > STEP * h + 0.05;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (Number.isNaN(d[k])) continue;
      if (i + 1 < nx && !Number.isNaN(d[k + 1]) && off(k, k + 1, dx, gx[k], gx[k + 1])) fit = 'edge';
      if (j + 1 < ny && !Number.isNaN(d[k + nx]) && off(k, k + nx, dy, gy[k], gy[k + nx])) fit = 'edge';
    }
    // samples that missed take the nearest sample's distance along their row (or the plane), so the text stays whole
    for (const k of missing) {
      const j = Math.floor(k / nx);
      let best = NaN, bd = Infinity;
      for (let i = 0; i < nx; i++) { const q = j * nx + i; if (!Number.isNaN(d[q]) && Math.abs(i - (k % nx)) < bd) { bd = Math.abs(i - (k % nx)); best = d[q]; } }
      d[k] = Number.isNaN(best) ? 0 : best;
    }
  }
  const at = (x: number, y: number): Vec => {
    const fx = Math.min(nx - 1, Math.max(0, (x + hw) / dx)), fy = Math.min(ny - 1, Math.max(0, (y + hh) / dy));
    const i = Math.min(nx - 2, Math.floor(fx)), j = Math.min(ny - 2, Math.floor(fy)), tx = fx - i, ty = fy - j;
    const q = j * nx + i;
    const depth = (d[q] * (1 - tx) + d[q + 1] * tx) * (1 - ty) + (d[q + nx] * (1 - tx) + d[q + nx + 1] * tx) * ty;
    return [0, 1, 2].map((k) => point[k] + u[k] * x + v[k] * y - n[k] * depth) as Vec;
  };
  return { n, u, v, fit, at, half: [hw, hh] };
}

/**
 * The label's strokes as flat ribbons lying on the surface (`lift` mm off it), for the hover ghost: each stroke a
 * strip of the engraved width, cut into pieces no longer than `seg` so it bends with the surface.
 */
export function labelRibbons(text: string, height: number, s: LabelSurface, lift = 0.05, seg = height / 4): { positions: Float32Array; index: Uint32Array } {
  const pos: number[] = [], idx: number[] = [];
  const w = strokeWidth(height) / 2;
  for (const [a0, b0, a1, b1] of textStrokes(text)) {
    const x0 = a0 * height, y0 = b0 * height, x1 = a1 * height, y1 = b1 * height;
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const tx = (x1 - x0) / len, ty = (y1 - y0) / len; // along the stroke, then across it
    const m = Math.max(1, Math.ceil((len + 2 * w) / Math.max(0.2, seg)));
    const base = pos.length / 3;
    for (let k = 0; k <= m; k++) {
      const t = -w + ((len + 2 * w) * k) / m;
      for (const side of [-w, w]) {
        const p = s.at(x0 + tx * t - ty * side, y0 + ty * t + tx * side);
        pos.push(p[0] + s.n[0] * lift, p[1] + s.n[1] * lift, p[2] + s.n[2] * lift);
      }
      if (k) { const q = base + 2 * (k - 1); idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    }
  }
  return { positions: new Float32Array(pos), index: new Uint32Array(idx) };
}
