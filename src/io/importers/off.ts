/**
 * OFF (Object File Format, Geomview): `OFF` header (also COFF, NOFF, …), counts, vertices, polygon faces.
 * Per-vertex and per-face extras (colours, normals) are skipped. Units are not stored.
 */
import { Soup, checkIndex, decodeText } from './common';
import type { Mesh } from '../../geometry/mesh';

export function readOff(buf: ArrayBuffer): Mesh {
  const lines = decodeText(buf).split(/\r?\n/).map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
  if (!lines.length) throw new Error('Empty OFF file');
  let li = 0;
  const head = lines[li].split(/\s+/);
  if (!/^[A-Za-z4]*OFF$/.test(head[0])) throw new Error('Not an OFF file');
  if (/[4n]/.test(head[0].slice(0, -3))) throw new Error('Only 3D OFF files are supported');
  // counts may follow the keyword on the same line
  let counts = head.slice(1).map(Number);
  li++;
  if (counts.length < 2) counts = lines[li++].split(/\s+/).map(Number);
  const [nv, nf] = counts;
  if (!(nv >= 0 && nf >= 0)) throw new Error('OFF counts are invalid');
  const pos = new Float64Array(nv * 3);
  for (let v = 0; v < nv; v++, li++) {
    if (li >= lines.length) throw new Error('OFF file ends early');
    const t = lines[li].split(/\s+/);
    pos[v * 3] = +t[0]; pos[v * 3 + 1] = +t[1]; pos[v * 3 + 2] = +t[2];
  }
  const soup = new Soup();
  const face: number[] = [];
  for (let f = 0; f < nf; f++, li++) {
    if (li >= lines.length) throw new Error('OFF file ends early');
    const t = lines[li].split(/\s+/).map(Number);
    face.length = 0;
    for (let k = 1; k <= t[0]; k++) { checkIndex(t[k], nv, 'OFF'); face.push(t[k]); }
    soup.polygon(pos, face);
  }
  return soup.mesh();
}
