import { weld, type Mesh } from '../../geometry/mesh';

/** Parse binary or ASCII STL into a welded, indexed mesh. */
export function parseStl(buf: ArrayBuffer): Mesh {
  return weld(readStlSoup(buf));
}

/** Raw triangle soup: 9 floats per triangle. */
export function readStlSoup(buf: ArrayBuffer): Float32Array {
  const dv = new DataView(buf);
  if (buf.byteLength >= 84) {
    const n = dv.getUint32(80, true);
    if (84 + n * 50 === buf.byteLength) {
      const out = new Float32Array(n * 9);
      for (let t = 0; t < n; t++) {
        const o = 84 + t * 50 + 12; // skip normal
        for (let k = 0; k < 9; k++) out[t * 9 + k] = dv.getFloat32(o + k * 4, true);
      }
      return out;
    }
  }
  const text = new TextDecoder().decode(buf);
  const nums: number[] = [];
  const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) nums.push(+m[1], +m[2], +m[3]);
  return new Float32Array(nums);
}

/** Write a binary STL (normals left zero, as most readers recompute them). */
export function writeStl(mesh: Mesh): ArrayBuffer {
  const n = mesh.indices.length / 3;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, n, true);
  const p = mesh.positions, ix = mesh.indices;
  for (let t = 0; t < n; t++) {
    const o = 84 + t * 50 + 12;
    for (let v = 0; v < 3; v++) {
      const i = ix[t * 3 + v] * 3;
      for (let k = 0; k < 3; k++) dv.setFloat32(o + (v * 3 + k) * 4, p[i + k], true);
    }
  }
  return buf;
}
