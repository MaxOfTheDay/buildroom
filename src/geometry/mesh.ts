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
