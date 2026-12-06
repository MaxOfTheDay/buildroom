/**
 * Cut faces for the section view: where a plane crosses a copy, the closed outlines of the material on the plane,
 * triangulated as flat faces in world space.
 *
 * The viewport's back-face caps only look like a filled cut when there is material behind the plane to look into.
 * They can't fill a slice (two planes, nothing behind) and they show holes in open meshes or where copies overlap.
 * These faces are exact: the outline of every triangle the plane crosses, chained edge to edge.
 *
 * Per copy: the plane goes into the mesh's own space (no vertex is transformed), each vertex gets its signed
 * distance, and every triangle with corners on both sides gives one segment between its two crossing edges. A
 * crossing is decided per edge (half-open: a vertex on the plane counts as in front), so the two triangles sharing
 * an edge agree on it and segments chain by edge into loops. Chains that don't close (open meshes) are dropped: the
 * caps still show those. Loops are nested by containment (even depth = material, odd = a hole), so inside-out or
 * mixed orientation meshes still fill correctly, and each outline with its holes is triangulated by earcut.
 */
import { ShapeUtils, Vector2 } from 'three';
import type { Mesh } from './mesh';

/** A plane in world space: n·p + c = 0, n of unit length. */
export interface FacePlane { n: [number, number, number]; c: number }
export interface FaceItem { meshId: string; matrix: ArrayLike<number> }
/** Per plane: triangles in world space (9 floats each), and how many outlines stayed open. */
export interface PlaneFaces { triangles: Float32Array; open: number }

/** Loops smaller than this (mm²) are slivers and are left out. */
const EPS_AREA = 1e-6;

interface Sphere { c: [number, number, number]; r: number }
const spheres = new WeakMap<Mesh, Sphere>();
function sphereOf(mesh: Mesh): Sphere {
  let s = spheres.get(mesh);
  if (s) return s;
  const p = mesh.positions;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const c: [number, number, number] = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
  s = { c, r: Math.hypot(x1 - c[0], y1 - c[1], z1 - c[2]) };
  spheres.set(mesh, s);
  return s;
}

let dist = new Float64Array(0);

/**
 * Closed loops where the plane (in the mesh's own space: nq·q + cq = 0) crosses the mesh, as flat xyz arrays in mesh
 * space, plus the number of chains that did not close.
 */
export function sliceLoops(mesh: Mesh, nq: [number, number, number], cq: number): { loops: Float64Array[]; open: number } {
  const p = mesh.positions, ix = mesh.indices, nv = p.length / 3;
  if (dist.length < nv) dist = new Float64Array(Math.max(nv, dist.length * 2));
  let pos = 0, neg = 0;
  for (let v = 0; v < nv; v++) {
    const d = nq[0] * p[3 * v] + nq[1] * p[3 * v + 1] + nq[2] * p[3 * v + 2] + cq;
    dist[v] = d;
    if (d >= 0) pos++; else neg++;
  }
  if (!pos || !neg) return { loops: [], open: 0 };
  // one point per crossed edge (keyed by its vertex pair), two neighbours per point
  const pointOf = new Map<number, number>();
  const pts: number[] = [];
  const nb: number[] = [];
  const point = (a: number, b: number) => {
    const lo = a < b ? a : b, hi = a < b ? b : a;
    const key = lo * nv + hi;
    let k = pointOf.get(key);
    if (k !== undefined) return k;
    const f = dist[lo] / (dist[lo] - dist[hi]);
    k = pts.length / 3;
    pts.push(p[3 * lo] + f * (p[3 * hi] - p[3 * lo]), p[3 * lo + 1] + f * (p[3 * hi + 1] - p[3 * lo + 1]), p[3 * lo + 2] + f * (p[3 * hi + 2] - p[3 * lo + 2]));
    nb.push(-1, -1);
    pointOf.set(key, k);
    return k;
  };
  const link = (a: number, b: number) => {
    if (nb[2 * a] < 0) nb[2 * a] = b; else if (nb[2 * a + 1] < 0) nb[2 * a + 1] = b; // a third segment (non-manifold) is left out
    if (nb[2 * b] < 0) nb[2 * b] = a; else if (nb[2 * b + 1] < 0) nb[2 * b + 1] = a;
  };
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t], b = ix[t + 1], c = ix[t + 2];
    const sa = dist[a] >= 0, sb = dist[b] >= 0, sc = dist[c] >= 0;
    if (sa === sb && sb === sc) continue;
    const e: number[] = [];
    if (sa !== sb) e.push(point(a, b));
    if (sb !== sc) e.push(point(b, c));
    if (sc !== sa) e.push(point(c, a));
    if (e.length === 2 && e[0] !== e[1]) link(e[0], e[1]);
  }
  // walk the chains
  const n = pts.length / 3;
  const seen = new Uint8Array(n);
  const loops: Float64Array[] = [];
  let open = 0;
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    const chain: number[] = [s];
    seen[s] = 1;
    let prev = -1, cur = s, closed = false;
    for (;;) {
      const a = nb[2 * cur], b = nb[2 * cur + 1];
      const next = a !== prev && a >= 0 ? a : b !== prev && b >= 0 ? b : -1;
      if (next < 0) break;
      if (next === s) { closed = chain.length > 2; break; }
      if (seen[next]) break;
      seen[next] = 1;
      chain.push(next);
      prev = cur; cur = next;
    }
    if (!closed) {
      // walk the other way from the start so the whole open chain is marked
      prev = nb[2 * s]; cur = s;
      let q = nb[2 * s + 1];
      while (q >= 0 && !seen[q]) { seen[q] = 1; const a = nb[2 * q], b = nb[2 * q + 1]; const nx = a !== cur ? a : b; cur = q; q = nx; }
      open++;
      continue;
    }
    const loop = new Float64Array(chain.length * 3);
    chain.forEach((k, i) => { loop[3 * i] = pts[3 * k]; loop[3 * i + 1] = pts[3 * k + 1]; loop[3 * i + 2] = pts[3 * k + 2]; });
    loops.push(loop);
  }
  return { loops, open };
}

interface Loop2 { pts: Vector2[]; area: number; box: [number, number, number, number] }

function area2(pts: Vector2[]) {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j].x * pts[i].y - pts[i].x * pts[j].y;
  return a / 2;
}
function inside(pt: Vector2, l: Loop2) {
  const [x0, y0, x1, y1] = l.box;
  if (pt.x < x0 || pt.x > x1 || pt.y < y0 || pt.y > y1) return false;
  let c = false;
  const p = l.pts;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i].y > pt.y) !== (p[j].y > pt.y) && pt.x < ((p[j].x - p[i].x) * (pt.y - p[i].y)) / (p[j].y - p[i].y) + p[i].x) c = !c;
  }
  return c;
}

/** Triangles (2D) filling loops nested by containment: even depth is material, odd depth a hole in its parent. */
export function fillLoops(loops2: Vector2[][]): Vector2[] {
  const loops: Loop2[] = loops2.filter((p) => p.length >= 3).map((pts) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of pts) { if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x; if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y; }
    return { pts, area: Math.abs(area2(pts)), box: [x0, y0, x1, y1] as [number, number, number, number] };
  }).filter((l) => l.area > EPS_AREA);
  // parent = the smallest loop containing this one; depth from the parents
  const parent = loops.map((l, i) => {
    let best = -1;
    for (let j = 0; j < loops.length; j++) {
      if (j === i || loops[j].area <= l.area || !inside(l.pts[0], loops[j])) continue;
      if (best < 0 || loops[j].area < loops[best].area) best = j;
    }
    return best;
  });
  const depth = parent.map(() => -1);
  const depthOf = (i: number): number => (depth[i] >= 0 ? depth[i] : (depth[i] = parent[i] < 0 ? 0 : depthOf(parent[i]) + 1));
  const out: Vector2[] = [];
  loops.forEach((l, i) => {
    if (depthOf(i) % 2) return;
    const holes = loops.filter((_, j) => parent[j] === i).map((h) => h.pts.slice());
    const contour = l.pts.slice();
    const tris = ShapeUtils.triangulateShape(contour, holes); // may reverse contour and holes in place
    const all = contour.concat(...holes);
    for (const t of tris) out.push(all[t[0]], all[t[1]], all[t[2]]);
  });
  return out;
}

/** Cut faces of every item on each plane (world space). */
export function sectionFaces(items: FaceItem[], planes: FacePlane[], meshOf: (id: string) => Mesh | undefined): PlaneFaces[] {
  return planes.map((pl) => {
    const [nx, ny, nz] = pl.n;
    // a basis on the plane: u = a × n for a helper axis a not along n, v = n × u
    const ax = Math.abs(nx) < 0.9 ? 1 : 0, ay = 1 - ax;
    let u: [number, number, number] = [ay * nz, -ax * nz, ax * ny - ay * nx];
    const ul = Math.hypot(...u); u = [u[0] / ul, u[1] / ul, u[2] / ul];
    const v: [number, number, number] = [ny * u[2] - nz * u[1], nz * u[0] - nx * u[2], nx * u[1] - ny * u[0]];
    const o = [-pl.c * nx, -pl.c * ny, -pl.c * nz];
    const tri: number[] = [];
    let open = 0;
    for (const it of items) {
      const mesh = meshOf(it.meshId);
      if (!mesh) continue;
      const m = it.matrix;
      // plane in mesh space: n·(L q + t) + c = (Lᵀ n)·q + (n·t + c)
      const nq: [number, number, number] = [0, 1, 2].map((j) => nx * m[4 * j] + ny * m[4 * j + 1] + nz * m[4 * j + 2]) as [number, number, number];
      const cq = nx * m[12] + ny * m[13] + nz * m[14] + pl.c;
      const s = sphereOf(mesh);
      const nl = Math.hypot(...nq);
      if (Math.abs(nq[0] * s.c[0] + nq[1] * s.c[1] + nq[2] * s.c[2] + cq) > s.r * nl + 1e-6) continue;
      const r = sliceLoops(mesh, nq, cq);
      open += r.open;
      if (!r.loops.length) continue;
      // to world, then onto the plane's 2D basis
      const loops2 = r.loops.map((l) => {
        const out: Vector2[] = [];
        for (let i = 0; i < l.length; i += 3) {
          const x = l[i], y = l[i + 1], z = l[i + 2];
          const wx = m[0] * x + m[4] * y + m[8] * z + m[12] - o[0];
          const wy = m[1] * x + m[5] * y + m[9] * z + m[13] - o[1];
          const wz = m[2] * x + m[6] * y + m[10] * z + m[14] - o[2];
          out.push(new Vector2(wx * u[0] + wy * u[1] + wz * u[2], wx * v[0] + wy * v[1] + wz * v[2]));
        }
        return out;
      });
      for (const q of fillLoops(loops2)) tri.push(o[0] + q.x * u[0] + q.y * v[0], o[1] + q.x * u[1] + q.y * v[1], o[2] + q.x * u[2] + q.y * v[2]);
    }
    return { triangles: new Float32Array(tri), open };
  });
}
