/** Indexed triangle mesh. Units: millimetres. */
export interface Mesh {
  positions: Float32Array; // xyz per vertex
  indices: Uint32Array; // 3 per triangle
}

export interface Bounds {
  min: [number, number, number];
  max: [number, number, number];
}

/**
 * Weld a triangle soup (as read from STL) into an indexed mesh.
 * Coordinates are quantised to `tolerance` (mm) and merged through an
 * open-addressing hash table on typed arrays (no string keys, no Map).
 */
export function weld(soup: Float32Array, tolerance = 1e-4): Mesh {
  const vIn = soup.length / 3;
  const inv = 1 / tolerance;
  let size = 1;
  while (size < vIn * 2) size <<= 1;
  const mask = size - 1;
  const table = new Int32Array(size).fill(-1);
  const q = new Int32Array(vIn * 3); // quantised coords of unique vertices
  const pos = new Float32Array(vIn * 3);
  const indices = new Uint32Array(vIn);
  let count = 0;
  for (let v = 0; v < vIn; v++) {
    const x = soup[v * 3], y = soup[v * 3 + 1], z = soup[v * 3 + 2];
    // NaN and ±Infinity quantise to 0 and would merge with a real vertex at the origin (or make it NaN): keep them apart
    // so that only their own triangles carry them (dropInvalid removes those)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      pos[count * 3] = x; pos[count * 3 + 1] = y; pos[count * 3 + 2] = z;
      indices[v] = count++;
      continue;
    }
    const qx = Math.round(x * inv) | 0, qy = Math.round(y * inv) | 0, qz = Math.round(z * inv) | 0;
    let h = (Math.imul(qx, 73856093) ^ Math.imul(qy, 19349663) ^ Math.imul(qz, 83492791)) & mask;
    for (;;) {
      const id = table[h];
      if (id === -1) {
        table[h] = count;
        q[count * 3] = qx; q[count * 3 + 1] = qy; q[count * 3 + 2] = qz;
        pos[count * 3] = x; pos[count * 3 + 1] = y; pos[count * 3 + 2] = z;
        indices[v] = count++;
        break;
      }
      if (q[id * 3] === qx && q[id * 3 + 1] === qy && q[id * 3 + 2] === qz) { indices[v] = id; break; }
      h = (h + 1) & mask;
    }
  }
  return { positions: pos.slice(0, count * 3), indices };
}

/**
 * Remove triangles that name the same vertex twice. Welding merges corners closer than its
 * tolerance, so slivers in scans and fine CAD tessellation collapse to such triangles. They have
 * no area, but left in they pair up edges three or four ways (false non-manifold and flipped
 * edges) and the 3MF spec forbids them (core §4.1.4: v1, v2, v3 distinct).
 * Returns the same mesh object when nothing collapsed.
 */
export function dropCollapsed(mesh: Mesh): { mesh: Mesh; dropped: number } {
  const idx = mesh.indices;
  let keep = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if (a !== b && b !== c && a !== c) keep++;
  }
  const dropped = idx.length / 3 - keep;
  if (dropped === 0) return { mesh, dropped };
  const out = new Uint32Array(keep * 3);
  let o = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    if (a !== b && b !== c && a !== c) { out[o++] = a; out[o++] = b; out[o++] = c; }
  }
  return { mesh: { positions: mesh.positions, indices: out }, dropped };
}

/**
 * Remove triangles with a corner that is not a finite number (NaN or ±Infinity in a damaged or badly exported file):
 * left in, they make the bounds, the re-centring and every check meaningless. Returns the same mesh when all are fine.
 */
export function dropInvalid(mesh: Mesh): { mesh: Mesh; dropped: number } {
  const p = mesh.positions, idx = mesh.indices;
  const bad = new Uint8Array(p.length / 3);
  let any = false;
  for (let v = 0; v < bad.length; v++) if (!Number.isFinite(p[v * 3]) || !Number.isFinite(p[v * 3 + 1]) || !Number.isFinite(p[v * 3 + 2])) { bad[v] = 1; any = true; }
  if (!any) return { mesh, dropped: 0 };
  const out = new Uint32Array(idx.length);
  let o = 0;
  for (let t = 0; t < idx.length; t += 3) {
    if (bad[idx[t]] || bad[idx[t + 1]] || bad[idx[t + 2]]) continue;
    out[o++] = idx[t]; out[o++] = idx[t + 1]; out[o++] = idx[t + 2];
  }
  return { mesh: { positions: p, indices: out.slice(0, o) }, dropped: (idx.length - o) / 3 };
}

/**
 * Keep only the vertices some triangle uses (in their order). Unused vertices (left by dropped triangles, or listed but
 * never used in an OBJ/PLY) would otherwise count in the bounds and shift the part's re-centring and size.
 * Returns the same mesh when every vertex is used.
 */
export function dropUnusedVertices(mesh: Mesh): Mesh {
  const n = mesh.positions.length / 3, idx = mesh.indices;
  const map = new Int32Array(n).fill(-1);
  for (let t = 0; t < idx.length; t++) map[idx[t]] = 0;
  let count = 0;
  for (let v = 0; v < n; v++) if (map[v] === 0) map[v] = count++;
  if (count === n) return mesh;
  const positions = new Float32Array(count * 3);
  for (let v = 0; v < n; v++) if (map[v] >= 0) positions.set(mesh.positions.subarray(v * 3, v * 3 + 3), map[v] * 3);
  const indices = new Uint32Array(idx.length);
  for (let t = 0; t < idx.length; t++) indices[t] = map[idx[t]];
  return { positions, indices };
}

export function bounds(mesh: Mesh): Bounds {
  const p = mesh.positions;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = p[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  return { min, max };
}

/** Apply a column-major 4x4 matrix to all vertices (returns a new mesh). */
export function transformMesh(mesh: Mesh, m: ArrayLike<number>): Mesh {
  const p = mesh.positions;
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], y = p[i + 1], z = p[i + 2];
    out[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    out[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    out[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
  return { positions: out, indices: mesh.indices };
}
