/**
 * Mesh repair on typed arrays (runs in the geometry worker):
 * 1. drop degenerate and duplicate triangles,
 * 2. orient every shell consistently, outward (positive volume),
 * 3. fill holes: each boundary loop is closed with a fan around its centroid.
 * Non-manifold edges are left alone and reported.
 */
import type { Mesh } from './mesh';

export interface RepairReport {
  removedDegenerate: number;
  removedDuplicate: number;
  flipped: number;
  holesFilled: number;
  addedTriangles: number;
  /** triangle ids in the repaired mesh that were added (hole fills), for the preview */
  added: Uint32Array;
  /** triangle ids in the repaired mesh that were turned outward, for the preview */
  turned: Uint32Array;
}

/** Half-edge adjacency for manifold edges: for each triangle edge, the neighbouring triangle (or -1). */
function neighbours(ix: Uint32Array, vCount: number): { nb: Int32Array; nbSame: Uint8Array; boundary: Uint8Array } {
  const T = ix.length / 3;
  const start = new Uint32Array(vCount + 1);
  for (let e = 0; e < T * 3; e++) { const i = ix[e], j = ix[e - (e % 3) + ((e % 3) + 1) % 3]; start[Math.min(i, j) + 1]++; }
  for (let v = 0; v < vCount; v++) start[v + 1] += start[v];
  const other = new Uint32Array(T * 3), edge = new Uint32Array(T * 3);
  const fill = start.slice(0, vCount);
  for (let e = 0; e < T * 3; e++) {
    const i = ix[e], j = ix[e - (e % 3) + ((e % 3) + 1) % 3];
    const s = fill[Math.min(i, j)]++;
    other[s] = Math.max(i, j); edge[s] = e;
  }
  const nb = new Int32Array(T * 3).fill(-1);
  const nbSame = new Uint8Array(T * 3); // 1 = neighbour walks the edge in the same direction (inconsistent)
  const boundary = new Uint8Array(T * 3); // 1 = no other triangle uses this edge
  for (let v = 0; v < vCount; v++) {
    for (let a = start[v]; a < start[v + 1]; a++) {
      let count = 0, b = -1;
      for (let c = start[v]; c < start[v + 1]; c++) if (c !== a && other[c] === other[a]) { count++; b = c; }
      if (count === 0) boundary[edge[a]] = 1;
      if (count !== 1) continue; // boundary or non-manifold
      const ea = edge[a], eb = edge[b];
      nb[ea] = Math.floor(eb / 3);
      nbSame[ea] = ix[ea] === ix[eb] ? 1 : 0;
    }
  }
  return { nb, nbSame, boundary };
}

/** Triangles whose winding disagrees with the majority of their shell, after making every shell outward. */
export function orientation(mesh: Mesh): { flip: Uint8Array; count: number } {
  const ix = mesh.indices, p = mesh.positions;
  const T = ix.length / 3;
  const { nb, nbSame } = neighbours(ix, p.length / 3);
  const flip = new Uint8Array(T), seen = new Uint8Array(T);
  const queue = new Int32Array(T);
  let count = 0;
  for (let s = 0; s < T; s++) {
    if (seen[s]) continue;
    let head = 0, tail = 0;
    queue[tail++] = s; seen[s] = 1;
    const members: number[] = [];
    while (head < tail) {
      const t = queue[head++];
      members.push(t);
      for (let k = 0; k < 3; k++) {
        const n = nb[t * 3 + k];
        if (n < 0 || seen[n]) continue;
        seen[n] = 1;
        flip[n] = flip[t] ^ nbSame[t * 3 + k];
        queue[tail++] = n;
      }
    }
    // signed volume of the shell as oriented; if negative, flip the whole shell
    let vol = 0;
    for (const t of members) {
      let a = ix[t * 3], b = ix[t * 3 + 1], c = ix[t * 3 + 2];
      if (flip[t]) { const x = b; b = c; c = x; }
      vol += p[a * 3] * (p[b * 3 + 1] * p[c * 3 + 2] - p[b * 3 + 2] * p[c * 3 + 1]) - p[a * 3 + 1] * (p[b * 3] * p[c * 3 + 2] - p[b * 3 + 2] * p[c * 3]) + p[a * 3 + 2] * (p[b * 3] * p[c * 3 + 1] - p[b * 3 + 1] * p[c * 3]);
    }
    if (vol < 0) for (const t of members) flip[t] ^= 1;
    let flips = 0;
    for (const t of members) flips += flip[t];
    count += flips;
  }
  return { flip, count };
}

export function repairMesh(mesh: Mesh): { mesh: Mesh; report: RepairReport } {
  const p = mesh.positions, src = mesh.indices;
  const T0 = src.length / 3;
  // 1. degenerate + duplicate triangles
  const keep: number[] = [];
  let removedDegenerate = 0, removedDuplicate = 0;
  // open-addressing hash of sorted vertex triples (typed arrays, no string keys)
  let size = 1;
  while (size < T0 * 2) size <<= 1;
  const mask = size - 1;
  const slot = new Int32Array(size).fill(-1);
  const sorted = new Uint32Array(T0 * 3);
  for (let t = 0; t < T0; t++) {
    const a = src[t * 3], b = src[t * 3 + 1], c = src[t * 3 + 2];
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (a === b || b === c || a === c || nx * nx + ny * ny + nz * nz < 1e-20) { removedDegenerate++; continue; }
    const lo = Math.min(a, b, c), hi = Math.max(a, b, c), mid = a + b + c - lo - hi;
    let h = (Math.imul(lo, 73856093) ^ Math.imul(mid, 19349663) ^ Math.imul(hi, 83492791)) & mask, dup = false;
    for (;;) {
      const k = slot[h];
      if (k < 0) { slot[h] = t; sorted[t * 3] = lo; sorted[t * 3 + 1] = mid; sorted[t * 3 + 2] = hi; break; }
      if (sorted[k * 3] === lo && sorted[k * 3 + 1] === mid && sorted[k * 3 + 2] === hi) { dup = true; break; }
      h = (h + 1) & mask;
    }
    if (dup) { removedDuplicate++; continue; }
    keep.push(a, b, c);
  }
  let ix = Uint32Array.from(keep);

  // 2. orientation
  const { flip, count: flipped } = orientation({ positions: p, indices: ix });
  const turned = new Uint32Array(flipped);
  for (let t = 0, n = 0; t < flip.length; t++) if (flip[t]) { const x = ix[t * 3 + 1]; ix[t * 3 + 1] = ix[t * 3 + 2]; ix[t * 3 + 2] = x; turned[n++] = t; }

  // 3. holes: directed boundary edges (an edge used once); the hole runs the opposite way
  const T = ix.length / 3;
  const vCount = p.length / 3;
  const { boundary } = neighbours(ix, vCount);
  const next = new Int32Array(vCount).fill(-1); // hole walk: j -> i for boundary edge i->j
  const starts: number[] = [];
  for (let e = 0; e < T * 3; e++) {
    if (!boundary[e]) continue;
    const i = ix[e], j = ix[e - (e % 3) + ((e % 3) + 1) % 3];
    if (next[j] < 0) { next[j] = i; starts.push(j); }
  }
  const pos: number[] = Array.from(p);
  const added: number[] = [];
  const extra: number[] = [];
  let holesFilled = 0;
  const used = new Uint8Array(vCount);
  for (const startV of starts) {
    if (used[startV]) continue;
    const loop: number[] = [];
    let v = startV, ok = false;
    for (let guard = 0; guard <= starts.length; guard++) {
      if (used[v]) { ok = v === startV && loop.length >= 3; break; }
      used[v] = 1; loop.push(v);
      const n = next[v];
      if (n < 0) break;
      v = n;
    }
    if (!ok) continue; // open chain (e.g. around a non-manifold edge): leave it
    holesFilled++;
    const base = T + extra.length / 3;
    if (loop.length === 3) { extra.push(loop[0], loop[1], loop[2]); added.push(base); continue; }
    const c = pos.length / 3;
    let cx = 0, cy = 0, cz = 0;
    for (const w of loop) { cx += pos[w * 3]; cy += pos[w * 3 + 1]; cz += pos[w * 3 + 2]; }
    pos.push(cx / loop.length, cy / loop.length, cz / loop.length);
    for (let k = 0; k < loop.length; k++) { extra.push(loop[k], loop[(k + 1) % loop.length], c); added.push(base + k); }
  }
  if (extra.length) { const n = new Uint32Array(ix.length + extra.length); n.set(ix); n.set(extra, ix.length); ix = n; }
  return {
    mesh: { positions: pos.length === p.length ? p.slice() : Float32Array.from(pos), indices: ix },
    report: { removedDegenerate, removedDuplicate, flipped, holesFilled, addedTriangles: extra.length / 3, added: Uint32Array.from(added), turned },
  };
}
