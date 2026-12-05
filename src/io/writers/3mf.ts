/**
 * 3MF writer (core spec): the model XML as a stream of text chunks, and the OPC package around it.
 *
 * Nothing here holds the whole document: `modelXmlChunks` yields ~64 KB pieces, `package3mf` deflates
 * each piece into the zip (`zip.ts`) as it arrives and returns the compressed output as a list of chunks (a Blob
 * takes them as they are). One string for the whole model hit V8's string limit (~536M characters,
 * about 7.4M triangles) and needed 3.5 GB to write 6.5M triangles.
 *
 * Pure and synchronous: runs in the geometry worker for exports, and in Node for fixtures and tests.
 */
import { strToU8 } from 'fflate';
import { zipChunks } from './zip';
import type { Mesh } from '../../geometry/mesh';

export const MODEL_REL = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel';
export const MODEL_PATH = '3D/3dmodel.model';
export const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>\n`;
export const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/${MODEL_PATH}" Id="rel0" Type="${MODEL_REL}"/></Relationships>\n`;

export interface ModelObject { id: number; name: string; mesh?: Mesh; components?: { objectId: number; transform: number[] }[] }
export interface ModelItem { objectId: number; transform?: number[] }
export interface ModelStats { triangles: number; skippedTriangles: number }

const xmlEscape = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
/** 3MF rows-of-3 affine from a column-major 4×4. */
const transformAttr = (m: number[]) => [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10], m[12], m[13], m[14]].map((v) => +v.toFixed(6)).join(' ');
/** Characters per yielded chunk (approximate). */
const CHUNK = 1 << 16;

/**
 * The model document, piece by piece. Lines are joined by '\n' exactly as one string would be.
 * Triangles that repeat a vertex index are left out: the spec requires v1, v2 and v3 to be distinct
 * (core §4.1.4), and lib3mf rejects the whole file otherwise. They have no area, so nothing is lost;
 * `stats` counts them.
 */
export function* modelXmlChunks(objects: ModelObject[], items: ModelItem[], unit = 'millimeter', metadata: Record<string, string> = {}, stats: ModelStats = { triangles: 0, skippedTriangles: 0 }): Generator<string> {
  let buf: string[] = [], size = 0;
  const line = (s: string) => { buf.push(s); size += s.length + 1; };
  const flush = () => { const s = buf.join('\n') + '\n'; buf = []; size = 0; return s; };

  line(`<?xml version="1.0" encoding="UTF-8"?>\n<model unit="${unit}" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">`);
  for (const [k, v] of Object.entries(metadata)) line(`<metadata name="${xmlEscape(k)}">${xmlEscape(v)}</metadata>`);
  line('<resources>');
  for (const o of objects) {
    line(`<object id="${o.id}" name="${xmlEscape(o.name)}" type="model">`);
    if (o.mesh) {
      line('<mesh><vertices>');
      const p = o.mesh.positions;
      for (let i = 0; i < p.length; i += 3) {
        line(`<vertex x="${+p[i].toFixed(5)}" y="${+p[i + 1].toFixed(5)}" z="${+p[i + 2].toFixed(5)}"/>`);
        if (size >= CHUNK) yield flush();
      }
      line('</vertices><triangles>');
      const ix = o.mesh.indices;
      for (let i = 0; i < ix.length; i += 3) {
        const a = ix[i], b = ix[i + 1], c = ix[i + 2];
        if (a === b || b === c || a === c) { stats.skippedTriangles++; continue; }
        stats.triangles++;
        line(`<triangle v1="${a}" v2="${b}" v3="${c}"/>`);
        if (size >= CHUNK) yield flush();
      }
      line('</triangles></mesh>');
    }
    if (o.components) { line('<components>'); for (const c of o.components) line(`<component objectid="${c.objectId}" transform="${transformAttr(c.transform)}"/>`); line('</components>'); }
    line('</object>');
  }
  line('</resources>\n<build>');
  for (const it of items) {
    line(`<item objectid="${it.objectId}"${it.transform ? ` transform="${transformAttr(it.transform)}"` : ''}/>`);
    if (size >= CHUNK) yield flush();
  }
  line('</build>\n</model>');
  yield flush();
}

/** The whole model document as one string: fixtures and tests (small models only). */
export const write3mfXml = (...args: Parameters<typeof modelXmlChunks>): string => [...modelXmlChunks(...args)].join('');

/**
 * Zip a model document into a 3MF package as it streams: each chunk is encoded, checksummed and
 * deflated on arrival (`zip.ts`), so memory stays near one chunk plus the compressed output.
 * Returns the archive as chunks.
 */
export function package3mf(modelChunks: Iterable<string>, level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 6): Uint8Array[] {
  const enc = new TextEncoder();
  function* encoded() { for (const c of modelChunks) yield enc.encode(c); }
  return zipChunks([
    { name: '[Content_Types].xml', data: [strToU8(CONTENT_TYPES)], deflate: false },
    { name: '_rels/.rels', data: [strToU8(ROOT_RELS)], deflate: false },
    { name: MODEL_PATH, data: encoded(), level },
  ]);
}

/** Concatenate chunks (tests and callers that need one buffer). */
export function joinChunks(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0));
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
