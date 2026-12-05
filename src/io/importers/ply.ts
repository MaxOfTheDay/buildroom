/**
 * PLY (Stanford polygon file): ASCII, binary little- and big-endian. Reads the vertex x/y/z and the face
 * index lists; every other element and property is skipped by its declared type. Units are not stored.
 */
import { Soup, checkIndex } from './common';
import type { Mesh } from '../../geometry/mesh';

type Scalar = 'i8' | 'u8' | 'i16' | 'u16' | 'i32' | 'u32' | 'f32' | 'f64';
const TYPES: Record<string, Scalar> = {
  char: 'i8', int8: 'i8', uchar: 'u8', uint8: 'u8', short: 'i16', int16: 'i16', ushort: 'u16', uint16: 'u16',
  int: 'i32', int32: 'i32', uint: 'u32', uint32: 'u32', float: 'f32', float32: 'f32', double: 'f64', float64: 'f64',
};
const SIZE: Record<Scalar, number> = { i8: 1, u8: 1, i16: 2, u16: 2, i32: 4, u32: 4, f32: 4, f64: 8 };
interface Prop { name: string; type: Scalar; list?: Scalar }
interface Element { name: string; count: number; props: Prop[] }

export function readPly(buf: ArrayBuffer): Mesh {
  const bytes = new Uint8Array(buf);
  // header ends at "end_header" + newline
  const headEnd = (() => {
    const s = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 64 * 1024)));
    const k = s.indexOf('end_header');
    if (k < 0) throw new Error('PLY header has no end_header');
    let e = k + 'end_header'.length;
    if (s[e] === '\r') e++;
    if (s[e] === '\n') e++;
    return { text: s.slice(0, k), offset: e };
  })();
  let format = '';
  const elements: Element[] = [];
  for (const raw of headEnd.text.split(/\r?\n/)) {
    const t = raw.trim().split(/\s+/);
    if (t[0] === 'format') format = t[1];
    else if (t[0] === 'element') elements.push({ name: t[1], count: +t[2], props: [] });
    else if (t[0] === 'property' && elements.length) {
      const el = elements[elements.length - 1];
      if (t[1] === 'list') el.props.push({ name: t[4], type: TYPES[t[3]], list: TYPES[t[2]] });
      else el.props.push({ name: t[2], type: TYPES[t[1]] });
    }
  }
  if (!['ascii', 'binary_little_endian', 'binary_big_endian'].includes(format)) throw new Error(`Unknown PLY format "${format}"`);
  for (const el of elements) for (const p of el.props) if (!p.type || (p.list === undefined && 'list' in p)) throw new Error(`Unknown PLY property type in ${el.name}`);

  const vEl = elements.find((e) => e.name === 'vertex');
  if (!vEl) throw new Error('PLY file has no vertices');
  const xi = vEl.props.findIndex((p) => p.name === 'x'), yi = vEl.props.findIndex((p) => p.name === 'y'), zi = vEl.props.findIndex((p) => p.name === 'z');
  if (xi < 0 || yi < 0 || zi < 0) throw new Error('PLY vertices have no x, y, z');
  const pos = new Float64Array(vEl.count * 3);
  const soup = new Soup();
  const face: number[] = [];

  if (format === 'ascii') {
    const text = new TextDecoder().decode(bytes.subarray(headEnd.offset));
    const tok = text.split(/\s+/).filter(Boolean);
    let k = 0;
    for (const el of elements) {
      for (let r = 0; r < el.count; r++) {
        for (let pi = 0; pi < el.props.length; pi++) {
          const p = el.props[pi];
          if (p.list) {
            const cnt = +tok[k++];
            if (isFaceList(el, p)) { face.length = 0; for (let j = 0; j < cnt; j++) { const v = +tok[k + j]; checkIndex(v, vEl.count, 'PLY'); face.push(v); } soup.polygon(pos, face); }
            k += cnt;
          } else {
            const v = +tok[k++];
            if (el === vEl) { if (pi === xi) pos[r * 3] = v; else if (pi === yi) pos[r * 3 + 1] = v; else if (pi === zi) pos[r * 3 + 2] = v; }
          }
        }
      }
      if (k > tok.length) throw new Error('PLY file ends early');
    }
  } else {
    const le = format === 'binary_little_endian';
    const dv = new DataView(buf);
    let o = headEnd.offset;
    const read = (t: Scalar): number => {
      if (o + SIZE[t] > dv.byteLength) throw new Error('PLY file ends early');
      let v: number;
      switch (t) {
        case 'i8': v = dv.getInt8(o); break;
        case 'u8': v = dv.getUint8(o); break;
        case 'i16': v = dv.getInt16(o, le); break;
        case 'u16': v = dv.getUint16(o, le); break;
        case 'i32': v = dv.getInt32(o, le); break;
        case 'u32': v = dv.getUint32(o, le); break;
        case 'f32': v = dv.getFloat32(o, le); break;
        default: v = dv.getFloat64(o, le);
      }
      o += SIZE[t];
      return v;
    };
    for (const el of elements) {
      // fixed-size elements we do not need are skipped in one step
      if (el !== vEl && !el.props.some((p) => p.list)) { o += el.count * el.props.reduce((s, p) => s + SIZE[p.type], 0); continue; }
      for (let r = 0; r < el.count; r++) {
        for (let pi = 0; pi < el.props.length; pi++) {
          const p = el.props[pi];
          if (p.list) {
            const cnt = read(p.list);
            if (isFaceList(el, p)) { face.length = 0; for (let j = 0; j < cnt; j++) { const v = read(p.type); checkIndex(v, vEl.count, 'PLY'); face.push(v); } soup.polygon(pos, face); }
            else o += cnt * SIZE[p.type];
          } else {
            const v = read(p.type);
            if (el === vEl) { if (pi === xi) pos[r * 3] = v; else if (pi === yi) pos[r * 3 + 1] = v; else if (pi === zi) pos[r * 3 + 2] = v; }
          }
        }
      }
    }
  }
  if (!soup.triangles) throw new Error('PLY file has no faces (point clouds cannot be printed)');
  return soup.mesh();
}

const isFaceList = (el: Element, p: Prop) => el.name === 'face' && (p.name === 'vertex_indices' || p.name === 'vertex_index');
