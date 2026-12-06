import type { Mesh } from './mesh';

/**
 * Smooth vertex normals for the selection outline: each face normal is added to its three corners weighted by the
 * corner's angle, then normalised. The outline pushes every vertex out along its normal, and a shared vertex must
 * move one way so the hull stays closed. Angle weights (not area weights) keep a box edge at 45° between its faces
 * however different the faces' sizes: with area weights a large top face pulled the edge normal almost onto itself,
 * so the hull barely grew past the narrow side and the outline broke up into dashes. Runs in the geometry worker,
 * once per mesh, soon after it is drawn (outline.ts warms it up before the first hover or click).
 */
export function vertexNormals(m: Mesh): Float32Array {
  // Plain arithmetic, no per-triangle arrays: 1M triangles took ~450 ms with small arrays per triangle, ~90 ms now
  //.
  const p = m.positions, idx = m.indices, n = new Float32Array(p.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const abx = p[b] - p[a], aby = p[b + 1] - p[a + 1], abz = p[b + 2] - p[a + 2]; // edge a→b
    const bcx = p[c] - p[b], bcy = p[c + 1] - p[b + 1], bcz = p[c + 2] - p[b + 2]; // edge b→c
    const cax = p[a] - p[c], cay = p[a + 1] - p[c + 1], caz = p[a + 2] - p[c + 2]; // edge c→a
    const nx = aby * bcz - abz * bcy, ny = abz * bcx - abx * bcz, nz = abx * bcy - aby * bcx;
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(nl > 0)) continue; // degenerate: no direction to add
    const lab = Math.sqrt(abx * abx + aby * aby + abz * abz), lbc = Math.sqrt(bcx * bcx + bcy * bcy + bcz * bcz), lca = Math.sqrt(cax * cax + cay * cay + caz * caz);
    // angle at each corner, between the edge leaving it and the reversed edge arriving at it
    const wa = cornerAngle(-(abx * cax + aby * cay + abz * caz), lab * lca) / nl;
    const wb = cornerAngle(-(bcx * abx + bcy * aby + bcz * abz), lbc * lab) / nl;
    const wc = cornerAngle(-(cax * bcx + cay * bcy + caz * bcz), lca * lbc) / nl;
    n[a] += nx * wa; n[a + 1] += ny * wa; n[a + 2] += nz * wa;
    n[b] += nx * wb; n[b + 1] += ny * wb; n[b + 2] += nz * wb;
    n[c] += nx * wc; n[c + 1] += ny * wc; n[c + 2] += nz * wc;
  }
  for (let v = 0; v < n.length; v += 3) {
    const x = n[v], y = n[v + 1], z = n[v + 2], l = Math.sqrt(x * x + y * y + z * z);
    if (l > 0) { n[v] = x / l; n[v + 1] = y / l; n[v + 2] = z / l; }
  }
  return n;
}

function cornerAngle(dot: number, len: number) {
  if (!(len > 0)) return 0;
  const c = dot / len;
  return Math.acos(c < -1 ? -1 : c > 1 ? 1 : c);
}
