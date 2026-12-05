/**
 * Minimal streaming ZIP writer for OPC packages (3MF).
 *
 * Each entry's data arrives in chunks and is deflated (or stored) as it comes; only the compressed
 * output is kept. Every local header carries the real CRC-32 and sizes (no data descriptors), because
 * stricter readers reject descriptors on stored entries: lib3mf reported fflate's streaming `Zip`
 * output as "ZIP file contains inconsistencies". The output is a list of chunks in file order.
 *
 * Plain ZIP only: an entry or archive past 4 GiB throws (ZIP64 is not written). For a 3MF that is
 * about 55M triangles of model XML.
 */
import { Deflate } from 'fflate';

export interface ZipEntryInput { name: string; data: Iterable<Uint8Array>; deflate?: boolean; level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 }

const LIMIT = 0xffffffff;
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
/** Running CRC-32 (pass the previous value; start with 0). */
export function crc32(data: Uint8Array, prev = 0): number {
  let c = ~prev;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

interface Written { name: Uint8Array; crc: number; size: number; csize: number; method: number; offset: number }

/** DOS date/time for 1980-01-01 00:00: a fixed stamp keeps output reproducible. */
const DOS_TIME = 0, DOS_DATE = (0 << 9) | (1 << 5) | 1;

function localHeader(w: Written): Uint8Array {
  const h = new Uint8Array(30 + w.name.length), v = new DataView(h.buffer);
  v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); // UTF-8 names
  v.setUint16(8, w.method, true); v.setUint16(10, DOS_TIME, true); v.setUint16(12, DOS_DATE, true);
  v.setUint32(14, w.crc, true); v.setUint32(18, w.csize, true); v.setUint32(22, w.size, true);
  v.setUint16(26, w.name.length, true); v.setUint16(28, 0, true);
  h.set(w.name, 30);
  return h;
}

function centralHeader(w: Written): Uint8Array {
  const h = new Uint8Array(46 + w.name.length), v = new DataView(h.buffer);
  v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); v.setUint16(6, 20, true); v.setUint16(8, 0x0800, true);
  v.setUint16(10, w.method, true); v.setUint16(12, DOS_TIME, true); v.setUint16(14, DOS_DATE, true);
  v.setUint32(16, w.crc, true); v.setUint32(20, w.csize, true); v.setUint32(24, w.size, true);
  v.setUint16(28, w.name.length, true); // extra, comment, disk, attributes: 0
  v.setUint32(42, w.offset, true);
  h.set(w.name, 46);
  return h;
}

/** Write the entries in order; returns the archive as chunks. */
export function zipChunks(entries: Iterable<ZipEntryInput>): Uint8Array[] {
  const out: Uint8Array[] = [];
  const written: Written[] = [];
  let offset = 0;
  const enc = new TextEncoder();
  for (const e of entries) {
    const body: Uint8Array[] = [];
    let crc = 0, size = 0, csize = 0;
    const deflater = e.deflate === false ? undefined : new Deflate({ level: e.level ?? 6 }, (data) => { body.push(data); csize += data.length; });
    let pending: Uint8Array | undefined;
    const feed = (chunk: Uint8Array, final: boolean) => {
      crc = crc32(chunk, crc); size += chunk.length;
      if (size > LIMIT) throw new Error(`${e.name} is larger than 4 GiB, which needs ZIP64 (not supported yet)`);
      if (deflater) deflater.push(chunk, final);
      else { body.push(chunk); csize += chunk.length; }
    };
    // hold one chunk back so the last push can be marked final
    for (const chunk of e.data) { if (pending) feed(pending, false); pending = chunk; }
    feed(pending ?? new Uint8Array(0), true);
    const w: Written = { name: enc.encode(e.name), crc, size, csize, method: deflater ? 8 : 0, offset };
    const head = localHeader(w);
    out.push(head, ...body);
    offset += head.length + csize;
    if (offset > LIMIT) throw new Error('The archive is larger than 4 GiB, which needs ZIP64 (not supported yet)');
    written.push(w);
  }
  const cdStart = offset;
  for (const w of written) { const c = centralHeader(w); out.push(c); offset += c.length; }
  const end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(8, written.length, true); v.setUint16(10, written.length, true);
  v.setUint32(12, offset - cdStart, true); v.setUint32(16, cdStart, true);
  out.push(end);
  return out;
}
