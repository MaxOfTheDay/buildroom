import type { Mesh } from './mesh';

/**
 * Splits every triangle into 4 with shared edge midpoints (no smoothing, stays welded).
 * Used to make dense benchmark meshes; typed-array edge hash, no Map.
 */
export function subdivide(m: Mesh): Mesh {
  const V = m.positions.length / 3, T = m.indices.length / 3;
  const pos = new Float32Array((V + T * 3) * 3);
  pos.set(m.positions);
  let next = V;
  let size = 1;
  while (size < T * 4) size <<= 1;
  const mask = size - 1;
  const keyA = new Int32Array(size).fill(-1), keyB = new Int32Array(size), val = new Uint32Array(size);
  const midpoint = (a: number, b: number) => {
    if (a > b) { const t = a; a = b; b = t; }
    let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) & mask;
    for (;;) {
      if (keyA[h] === -1) {
        keyA[h] = a; keyB[h] = b;
        const id = next++;
        for (let c = 0; c < 3; c++) pos[id * 3 + c] = (pos[a * 3 + c] + pos[b * 3 + c]) / 2;
        val[h] = id;
        return id;
      }
      if (keyA[h] === a && keyB[h] === b) return val[h];
      h = (h + 1) & mask;
    }
  };
  const ix = new Uint32Array(T * 12);
  for (let t = 0; t < T; t++) {
    const a = m.indices[t * 3], b = m.indices[t * 3 + 1], c = m.indices[t * 3 + 2];
    const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
    ix.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], t * 12);
  }
  return { positions: pos.slice(0, next * 3), indices: ix };
}
