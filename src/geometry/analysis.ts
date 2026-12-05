import type { Mesh } from './mesh';

export interface MeshReport {
  triangles: number;
  vertices: number;
  boundaryEdges: number; // edges used by one triangle (open edges)
  holes: number; // closed loops of boundary edges
  nonManifoldEdges: number; // edges used by more than two triangles
  flippedEdges: number; // edges whose two triangles disagree on orientation
  degenerateTriangles: number;
  shells: number;
  watertight: boolean;
  volume: number; // mm³, signed-volume method (meaningful when watertight)
  area: number; // mm²
  /** triangle ids touching an open or non-manifold edge, for highlighting */
  problemTriangles: Uint32Array;
}

/**
 * Topology + basic metrics in O(n), typed arrays only.
 * Edges are bucketed by their lower vertex (CSR layout), so each bucket is tiny
 * and is sorted in place. The mesh must be welded first.
 */
export function analyzeMesh(mesh: Mesh): MeshReport {
  const { positions: p, indices: ix } = mesh;
  const triCount = ix.length / 3;
  const vCount = p.length / 3;
  const eCount = triCount * 3;

  // --- per-triangle metrics + bucket sizes
  const start = new Uint32Array(vCount + 1);
  let degenerate = 0, volume = 0, area = 0;
  for (let t = 0; t < triCount; t++) {
    const a = ix[t * 3], b = ix[t * 3 + 1], c = ix[t * 3 + 2];
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    const bx = p[b * 3], by = p[b * 3 + 1], bz = p[b * 3 + 2];
    const cx = p[c * 3], cy = p[c * 3 + 1], cz = p[c * 3 + 2];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const twiceArea = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (twiceArea < 1e-10 || a === b || b === c || a === c) degenerate++;
    area += twiceArea / 2;
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    start[(a < b ? a : b) + 1]++;
    start[(b < c ? b : c) + 1]++;
    start[(c < a ? c : a) + 1]++;
  }
  for (let v = 0; v < vCount; v++) start[v + 1] += start[v];

  // --- fill buckets: other vertex, triangle, direction
  const other = new Uint32Array(eCount);
  const tri = new Uint32Array(eCount);
  const dir = new Int8Array(eCount);
  const fill = start.slice(0, vCount);
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const i = ix[t * 3 + k], j = ix[t * 3 + ((k + 1) % 3)];
      const lo = i < j ? i : j, hi = i < j ? j : i;
      const s = fill[lo]++;
      other[s] = hi; tri[s] = t; dir[s] = i < j ? 1 : -1;
    }
  }

  // --- union-find over triangles (shells)
  const parent = new Int32Array(triCount);
  for (let i = 0; i < triCount; i++) parent[i] = i;
  const find = (i: number): number => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };

  let boundary = 0, nonManifold = 0, flipped = 0;
  const problem: number[] = [];
  const bA: number[] = [], bB: number[] = []; // boundary edge endpoints
  for (let v = 0; v < vCount; v++) {
    const s0 = start[v], s1 = start[v + 1];
    // insertion sort of the small bucket by `other`
    for (let i = s0 + 1; i < s1; i++) {
      const o = other[i], tr = tri[i], d = dir[i];
      let j = i - 1;
      while (j >= s0 && other[j] > o) { other[j + 1] = other[j]; tri[j + 1] = tri[j]; dir[j + 1] = dir[j]; j--; }
      other[j + 1] = o; tri[j + 1] = tr; dir[j + 1] = d;
    }
    let i = s0;
    while (i < s1) {
      let j = i + 1, dsum = dir[i];
      const root = find(tri[i]);
      while (j < s1 && other[j] === other[i]) { dsum += dir[j]; parent[find(tri[j])] = root; j++; }
      const n = j - i;
      if (n === 1) { boundary++; problem.push(tri[i]); bA.push(v); bB.push(other[i]); }
      else if (n > 2) { nonManifold++; problem.push(tri[i]); }
      else if (dsum !== 0) flipped++;
      i = j;
    }
  }

  // --- holes = connected components of the boundary-edge graph
  let holes = 0;
  if (boundary > 0) {
    const vp = new Map<number, number>();
    const f = (x: number): number => { let r = x; while (vp.get(r)! !== r) r = vp.get(r)!; vp.set(x, r); return r; };
    for (let e = 0; e < bA.length; e++) {
      if (!vp.has(bA[e])) vp.set(bA[e], bA[e]);
      if (!vp.has(bB[e])) vp.set(bB[e], bB[e]);
      const ra = f(bA[e]), rb = f(bB[e]);
      if (ra !== rb) vp.set(ra, rb);
    }
    const roots = new Set<number>();
    for (const k of vp.keys()) roots.add(f(k));
    holes = roots.size;
  }

  let shells = 0;
  for (let t = 0; t < triCount; t++) if (find(t) === t) shells++;

  return {
    triangles: triCount,
    vertices: vCount,
    boundaryEdges: boundary,
    holes,
    nonManifoldEdges: nonManifold,
    flippedEdges: flipped,
    degenerateTriangles: degenerate,
    shells,
    watertight: boundary === 0 && nonManifold === 0 && flipped === 0,
    volume: Math.abs(volume),
    area,
    problemTriangles: Uint32Array.from(problem),
  };
}
