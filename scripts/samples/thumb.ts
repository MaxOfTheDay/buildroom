/**
 * Tiny software renderer for sample thumbnails: orthographic three-quarter view, z-buffer,
 * flat grey shading, transparent background, written as an 8-bit grey+alpha PNG (fflate zlib).
 * Grey on transparent reads in both themes; the gallery puts it on a neutral tile.
 */
import { zlibSync } from 'fflate';
import type { Mesh } from '../../src/geometry/mesh';

export function renderThumb(meshes: { mesh: Mesh; offset?: [number, number, number] }[], size = 160): Uint8Array {
  // view: rotate -35° about Z, then tilt 55° about X (looking down from the front-right)
  const az = (-35 * Math.PI) / 180, el = (55 * Math.PI) / 180;
  const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
  const view = (x: number, y: number, z: number): [number, number, number] => {
    const x1 = x * ca - y * sa, y1 = x * sa + y * ca;
    return [x1, y1 * ce + z * se, -y1 * se + z * ce]; // screen x, screen y (up), depth (towards viewer = larger)
  };
  const tris: number[][] = [];
  let min = [Infinity, Infinity], max = [-Infinity, -Infinity];
  for (const { mesh, offset = [0, 0, 0] } of meshes) {
    const p = mesh.positions, ix = mesh.indices;
    for (let t = 0; t < ix.length / 3; t++) {
      const v = [0, 1, 2].map((k) => { const i = ix[t * 3 + k] * 3; return view(p[i] + offset[0], p[i + 1] + offset[1], p[i + 2] + offset[2]); });
      for (const q of v) for (const a of [0, 1]) { min[a] = Math.min(min[a], q[a]); max[a] = Math.max(max[a], q[a]); }
      tris.push(v.flat());
    }
  }
  const pad = 0.08 * size, scale = (size - 2 * pad) / Math.max(max[0] - min[0], max[1] - min[1]);
  const ox = (size - (max[0] - min[0]) * scale) / 2, oy = (size - (max[1] - min[1]) * scale) / 2;
  const depth = new Float32Array(size * size).fill(-Infinity);
  const grey = new Uint8Array(size * size), alpha = new Uint8Array(size * size);
  const L = norm([-0.4, 0.6, 0.7]);
  for (const t of tris) {
    const P = [0, 1, 2].map((k) => [ox + (t[k * 3] - min[0]) * scale, size - (oy + (t[k * 3 + 1] - min[1]) * scale), t[k * 3 + 2]]);
    const u = [t[3] - t[0], t[4] - t[1], t[5] - t[2]], w = [t[6] - t[0], t[7] - t[1], t[8] - t[2]];
    const n = norm([u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]);
    const lit = Math.abs(n[0] * L[0] + n[1] * L[1] + n[2] * L[2]); // two-sided: flipped faces still draw
    const g = Math.round(110 + 120 * lit);
    const x0 = Math.max(0, Math.floor(Math.min(P[0][0], P[1][0], P[2][0]))), x1 = Math.min(size - 1, Math.ceil(Math.max(P[0][0], P[1][0], P[2][0])));
    const y0 = Math.max(0, Math.floor(Math.min(P[0][1], P[1][1], P[2][1]))), y1 = Math.min(size - 1, Math.ceil(Math.max(P[0][1], P[1][1], P[2][1])));
    const area = edge(P[0], P[1], P[2][0], P[2][1]);
    if (Math.abs(area) < 1e-9) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const b0 = edge(P[1], P[2], px, py) / area, b1 = edge(P[2], P[0], px, py) / area, b2 = 1 - b0 - b1;
      if (b0 < 0 || b1 < 0 || b2 < 0) continue;
      const z = b0 * P[0][2] + b1 * P[1][2] + b2 * P[2][2], i = y * size + x;
      if (z > depth[i]) { depth[i] = z; grey[i] = g; alpha[i] = 255; }
    }
  }
  // PNG: colour type 4 (grey + alpha), filter 0 per row
  const raw = new Uint8Array(size * (size * 2 + 1));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const o = y * (size * 2 + 1) + 1 + x * 2; raw[o] = grey[y * size + x]; raw[o + 1] = alpha[y * size + x]; }
  const ihdr = new Uint8Array(13); const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, size); dv.setUint32(4, size); ihdr[8] = 8; ihdr[9] = 4;
  return concat([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlibSync(raw, { level: 9 })), chunk('IEND', new Uint8Array(0))]);
}

const norm = (v: number[]) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const edge = (a: number[], b: number[], x: number, y: number) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
const concat = (parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length), dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let c = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ out[i]) & 0xff] ^ (c >>> 8);
  dv.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0);
  return out;
}
