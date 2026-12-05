import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { read3mf, parseTransform } from '../src/io/importers/3mf';
import { write3mfXml, CONTENT_TYPES, ROOT_RELS } from '../src/io/writers/3mf';
import { importBuffer } from '../src/io/import';
import { parseStl } from '../src/io/importers/stl';
import { worldBounds } from '../src/core/model/bounds';
import { bounds } from '../src/geometry/mesh';

const load = (f: string) => { const b = readFileSync(`test/fixtures/${f}`); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const pack = (xml: string) => { const z = zipSync({ '[Content_Types].xml': strToU8(CONTENT_TYPES), '_rels/.rels': strToU8(ROOT_RELS), '3D/3dmodel.model': strToU8(xml) }); return z.buffer.slice(z.byteOffset, z.byteOffset + z.byteLength) as ArrayBuffer; };

describe('3MF reader', () => {
  it('converts the 3MF row-vector transform to column-major', () => {
    expect(parseTransform('1 2 3 4 5 6 7 8 9 10 11 12')).toEqual([1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0, 10, 11, 12, 1]);
    expect(() => parseTransform('1 2 3')).toThrow();
  });

  it('reads objects once and one placement per build item', () => {
    const r = importBuffer(load('Batch_tray.3mf'), 'Batch_tray.3mf');
    expect(r.format).toBe('3mf');
    expect(r.units).toBe('mm');
    expect(r.parts.map((p) => [p.name, p.placements.length])).toEqual([['Clip_A', 3], ['Knob', 2], ['Bushing', 1]]);
    for (const p of r.parts) expect(p.analysis.watertight).toBe(true);
  });

  it('keeps the file placement: world bounds match the original STL moved by the item transform', () => {
    const r = importBuffer(load('Batch_tray.3mf'), 'Batch_tray.3mf');
    const clip = r.parts.find((p) => p.name === 'Clip_A')!;
    const orig = bounds(parseStl(load('Clip_A.stl')));
    const placed = worldBounds(clip.bounds, clip.placements[0]);
    for (let k = 0; k < 3; k++) {
      expect(placed.min[k]).toBeCloseTo(orig.min[k] + [-120, -120, 0][k], 3);
      expect(placed.max[k]).toBeCloseTo(orig.max[k] + [-120, -120, 0][k], 3);
    }
  });

  it('flattens components and converts centimetres to millimetres', () => {
    const r = importBuffer(load('Assembly_cm.3mf'), 'Assembly_cm.3mf');
    expect(r.units).toBe('cm');
    expect(r.parts).toHaveLength(1);
    const p = r.parts[0];
    expect(p.name).toBe('Bracket assembly');
    const bracket = bounds(parseStl(load('Bracket_L_v3.stl'))), plate = bounds(parseStl(load('Cover_plate.stl')));
    expect(p.analysis.triangles).toBe(parseStl(load('Bracket_L_v3.stl')).indices.length / 3 + parseStl(load('Cover_plate.stl')).indices.length / 3);
    const w = worldBounds(p.bounds, p.placements[0]);
    expect(w.min[0]).toBeCloseTo(Math.min(bracket.min[0], plate.min[0]) + 40, 2);
    expect(w.max[1]).toBeCloseTo(Math.max(bracket.max[1], plate.max[1] + 60) + 20, 2);
  });

  it('reports broken packages in plain words', () => {
    expect(() => read3mf(pack('<model unit="millimeter"><resources/><build/></model>'))).toThrow(/no items/);
    expect(() => read3mf(pack('<model unit="parsec"><resources/><build/></model>'))).toThrow(/Unknown unit/);
    const bad = write3mfXml([{ id: 1, name: 'x', mesh: { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 7]) } }], [{ objectId: 1 }]);
    expect(() => read3mf(pack(bad))).toThrow(/missing vertex/);
  });
});
