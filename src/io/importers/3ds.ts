/**
 * 3D Studio (.3ds): binary chunks. One part per named object's triangle mesh (vertex list 0x4110 +
 * face list 0x4120). 3DS stores vertices in world coordinates, Z up; units are not stored.
 */
import { Soup, baseName, checkIndex, type RawPart } from './common';
import type { Units } from '../../core/model/types';

export function read3ds(buf: ArrayBuffer, fileName: string): { units: Units; parts: RawPart[]; warnings: string[] } {
  const dv = new DataView(buf);
  if (buf.byteLength < 6 || dv.getUint16(0, true) !== 0x4d4d) throw new Error('Not a 3DS file');
  const parts: RawPart[] = [];
  const chunks = (start: number, end: number, fn: (id: number, body: number, next: number) => void) => {
    let o = start;
    while (o + 6 <= end) {
      const id = dv.getUint16(o, true), len = dv.getUint32(o + 2, true);
      if (len < 6 || o + len > end) break;
      fn(id, o + 6, o + len);
      o += len;
    }
  };
  const cstring = (o: number, end: number) => { let s = ''; while (o < end && dv.getUint8(o)) s += String.fromCharCode(dv.getUint8(o++)); return { s, next: o + 1 }; };

  chunks(6, Math.min(dv.getUint32(2, true), buf.byteLength), (id, body, next) => {
    if (id !== 0x3d3d) return; // editor
    chunks(body, next, (id2, body2, next2) => {
      if (id2 !== 0x4000) return; // named object
      const { s: name, next: after } = cstring(body2, next2);
      chunks(after, next2, (id3, body3, next3) => {
        if (id3 !== 0x4100) return; // triangle mesh
        let pos = new Float64Array();
        const soup = new Soup();
        chunks(body3, next3, (id4, b4) => {
          if (id4 === 0x4110) {
            const n = dv.getUint16(b4, true);
            pos = new Float64Array(n * 3);
            for (let i = 0; i < n * 3; i++) pos[i] = dv.getFloat32(b4 + 2 + i * 4, true);
          } else if (id4 === 0x4120) {
            const n = dv.getUint16(b4, true);
            const nv = pos.length / 3;
            for (let i = 0; i < n; i++) {
              const o = b4 + 2 + i * 8;
              const a = dv.getUint16(o, true), b = dv.getUint16(o + 2, true), c = dv.getUint16(o + 4, true);
              for (const v of [a, b, c]) checkIndex(v, nv, fileName);
              soup.tri(pos, a, b, c);
            }
          }
        });
        if (soup.triangles) parts.push({ name: name || baseName(fileName), mesh: soup.mesh(), items: [] });
      });
    });
  });
  if (parts.length === 1) parts[0].name = baseName(fileName);
  return { units: 'unknown', parts, warnings: [] };
}
