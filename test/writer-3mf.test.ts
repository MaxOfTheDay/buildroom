import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { modelXmlChunks, package3mf, joinChunks, write3mfXml, MODEL_PATH, type ModelStats } from '../src/io/writers/3mf';
import { read3mf } from '../src/io/importers/3mf';
import { boxMesh } from '../src/geometry/client';
import { subdivide } from '../src/geometry/subdivide';

const T = (x: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];
const buf = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

describe('3MF writer', () => {
  it('streams a large model in many chunks that join to the same document', () => {
    let m = boxMesh(10, 10, 10);
    for (let k = 0; k < 5; k++) m = subdivide(m); // 12k triangles
    const objects = [{ id: 1, name: 'Dense', mesh: m }], items = [{ objectId: 1, transform: T(0) }, { objectId: 1, transform: T(20) }];
    const chunks = [...modelXmlChunks(objects, items)];
    expect(chunks.length).toBeGreaterThan(5);
    expect(Math.max(...chunks.map((c) => c.length))).toBeLessThan(70_000);
    const zipped = package3mf(modelXmlChunks(objects, items));
    const files = unzipSync(joinChunks(zipped));
    expect(strFromU8(files[MODEL_PATH])).toBe(chunks.join(''));
    const back = read3mf(buf(joinChunks(zipped)));
    expect(back.objects[0].mesh.indices.length).toBe(m.indices.length);
    expect(back.items).toHaveLength(2);
  });

  it('leaves out triangles that repeat a vertex (spec: v1, v2, v3 distinct) and counts them', () => {
    const mesh = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]), indices: new Uint32Array([0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2, 1, 1, 2, 3, 0, 3]) };
    const stats: ModelStats = { triangles: 0, skippedTriangles: 0 };
    const xml = [...modelXmlChunks([{ id: 1, name: 't', mesh }], [{ objectId: 1 }], 'millimeter', {}, stats)].join('');
    expect(stats).toEqual({ triangles: 4, skippedTriangles: 2 });
    expect(xml.match(/<triangle /g)).toHaveLength(4);
    expect(xml).not.toContain('v1="1" v2="1"');
    expect(write3mfXml([{ id: 1, name: 't', mesh }], [{ objectId: 1 }])).toBe(xml);
  });
});

describe('zip writer', () => {
  it('writes sizes and CRC in every local header (no data descriptors) and round-trips', async () => {
    const { zipChunks, crc32 } = await import('../src/io/writers/zip');
    const text = 'hello 3MF '.repeat(10_000);
    const bytes = joinChunks(zipChunks([
      { name: 'a.txt', data: [new TextEncoder().encode('stored')], deflate: false },
      { name: 'dir/b.txt', data: [new TextEncoder().encode(text.slice(0, 50_000)), new TextEncoder().encode(text.slice(50_000))] },
    ]));
    const v = new DataView(bytes.buffer);
    expect(v.getUint32(0, true)).toBe(0x04034b50);
    expect(v.getUint16(6, true) & 0x8).toBe(0);              // no data descriptor flag
    expect(v.getUint32(14, true)).toBe(crc32(new TextEncoder().encode('stored')));
    expect(v.getUint32(18, true)).toBe(6);                    // compressed size = stored size
    const files = unzipSync(bytes);
    expect(strFromU8(files['a.txt'])).toBe('stored');
    expect(strFromU8(files['dir/b.txt'])).toBe(text);
    expect(crc32(new TextEncoder().encode('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339);
  });
});
