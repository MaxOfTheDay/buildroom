/**
 * Wavefront OBJ: `v` vertices and `f` faces (any polygon, negative indices allowed), one part per `o` object.
 * Groups (`g`) and materials are ignored: CAD exports split one body into groups by material.
 * Units are not stored in OBJ; coordinates are taken as millimetres, as for STL.
 */
import { Soup, baseName, checkIndex, decodeText, type RawPart } from './common';
import type { Units } from '../../core/model/types';

export function readObj(buf: ArrayBuffer, fileName: string): { units: Units; parts: RawPart[]; warnings: string[] } {
  const text = decodeText(buf);
  let pos = new Float64Array(3 * 1024);
  let nv = 0;
  const parts: RawPart[] = [];
  let soup = new Soup();
  let name = baseName(fileName);
  const face: number[] = [];
  const flush = () => { if (soup.triangles) parts.push({ name, mesh: soup.mesh(), items: [] }); soup = new Soup(); };

  let i = 0;
  const n = text.length;
  while (i < n) {
    let e = text.indexOf('\n', i);
    if (e < 0) e = n;
    let line = text.slice(i, e);
    i = e + 1;
    // line continuation
    while (line.endsWith('\\') && i < n) { let e2 = text.indexOf('\n', i); if (e2 < 0) e2 = n; line = line.slice(0, -1) + ' ' + text.slice(i, e2); i = e2 + 1; }
    const c0 = line.charCodeAt(0), c1 = line.charCodeAt(1);
    if (c0 === 118 /* v */ && (c1 === 32 || c1 === 9)) {
      const t = line.trim().split(/\s+/);
      if (nv * 3 + 3 > pos.length) { const p2 = new Float64Array(pos.length * 2); p2.set(pos); pos = p2; }
      pos[nv * 3] = +t[1]; pos[nv * 3 + 1] = +t[2]; pos[nv * 3 + 2] = +t[3];
      nv++;
    } else if (c0 === 102 /* f */ && (c1 === 32 || c1 === 9)) {
      const t = line.trim().split(/\s+/);
      face.length = 0;
      for (let k = 1; k < t.length; k++) {
        let v = parseInt(t[k], 10);
        if (v < 0) v = nv + v; else v -= 1;
        checkIndex(v, nv, fileName);
        face.push(v);
      }
      soup.polygon(pos, face);
    } else if (c0 === 111 /* o */ && (c1 === 32 || c1 === 9)) {
      flush();
      name = line.slice(2).trim() || baseName(fileName);
    }
  }
  flush();
  return { units: 'unknown', parts, warnings: [] };
}
