import type { Mesh } from './mesh';

/**
 * Smooth vertex normals for the selection outline: each face normal is added to its three corners weighted by the
 * corner's angle, then normalised. The outline pushes every vertex out along its normal, and a shared vertex must
 * move one way so the hull stays closed. Angle weights (not area weights) keep a box edge at 45° between its faces
 * however different the faces' sizes: with area weights a large top face pulled the edge normal almost onto itself,
 * so the hull barely grew past the narrow side and the outline broke up into dashes. Runs in the geometry worker,
 * only for meshes that get selected or hovered.
 */
export function vertexNormals(m: Mesh): Float32Array {
  const p = m.positions, idx = m.indices, n = new Float32Array(p.length);
  const e = [0, 0, 0, 0, 0, 0, 0, 0, 0]; // edges a→b, b→c, c→a
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    for (let k = 0; k < 3; k++) {
      const from = v[k], to = v[(k + 1) % 3];
      e[k * 3] = p[to] - p[from]; e[k * 3 + 1] = p[to + 1] - p[from + 1]; e[k * 3 + 2] = p[to + 2] - p[from + 2];
    }
    const nx = e[1] * e[5] - e[2] * e[4], ny = e[2] * e[3] - e[0] * e[5], nz = e[0] * e[4] - e[1] * e[3];
    const nl = Math.hypot(nx, ny, nz);
    if (!(nl > 0)) continue; // degenerate: no direction to add
    for (let k = 0; k < 3; k++) {
      // angle at corner k, between the edge leaving it and the reversed edge arriving at it
      const o = k * 3, q = ((k + 2) % 3) * 3;
      const dot = -(e[o] * e[q] + e[o + 1] * e[q + 1] + e[o + 2] * e[q + 2]);
      const len = Math.hypot(e[o], e[o + 1], e[o + 2]) * Math.hypot(e[q], e[q + 1], e[q + 2]);
      const w = len > 0 ? Math.acos(Math.max(-1, Math.min(1, dot / len))) / nl : 0;
      n[v[k]] += nx * w; n[v[k] + 1] += ny * w; n[v[k] + 2] += nz * w;
    }
  }
  for (let v = 0; v < n.length; v += 3) {
    const l = Math.hypot(n[v], n[v + 1], n[v + 2]);
    if (l > 0) { n[v] /= l; n[v + 1] /= l; n[v + 2] /= l; }
  }
  return n;
}
