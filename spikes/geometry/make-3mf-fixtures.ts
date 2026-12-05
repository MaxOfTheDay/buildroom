/**
 * Writes 3MF fixtures built from the STL fixtures (run after `npm run fixtures`):
 * - Batch_tray.3mf: three objects, six build items (one rotated), millimetres.
 * - Assembly_cm.3mf: an object made of two components, in centimetres.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { parseStl } from '../../src/io/importers/stl';
import { write3mfXml, CONTENT_TYPES, ROOT_RELS } from '../../src/io/importers/3mf';
import type { Mesh } from '../../src/geometry/mesh';

const dir = 'test/fixtures';
const stl = (n: string): Mesh => { const b = readFileSync(`${dir}/${n}.stl`); return parseStl(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); };
const T = (x: number, y: number, z: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const RZ90 = (x: number, y: number, z: number) => [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const pack = (xml: string) => Buffer.from(zipSync({ '[Content_Types].xml': strToU8(CONTENT_TYPES), '_rels/.rels': strToU8(ROOT_RELS), '3D/3dmodel.model': strToU8(xml) }));
const scaled = (m: Mesh, s: number): Mesh => ({ positions: m.positions.map((v) => v * s), indices: m.indices });

writeFileSync(`${dir}/Batch_tray.3mf`, pack(write3mfXml(
  [{ id: 1, name: 'Clip_A', mesh: stl('Clip_A') }, { id: 2, name: 'Knob', mesh: stl('Knob') }, { id: 3, name: 'Bushing', mesh: stl('Bushing') }],
  [{ objectId: 1, transform: T(-120, -120, 0) }, { objectId: 1, transform: T(-80, -120, 0) }, { objectId: 1, transform: RZ90(-30, -120, 0) },
   { objectId: 2, transform: T(0, -60, 0) }, { objectId: 2, transform: T(60, -60, 0) }, { objectId: 3 }],
)));

writeFileSync(`${dir}/Assembly_cm.3mf`, pack(write3mfXml(
  [{ id: 1, name: 'Bracket', mesh: scaled(stl('Bracket_L_v3'), 0.1) }, { id: 2, name: 'Plate', mesh: scaled(stl('Cover_plate'), 0.1) },
   { id: 3, name: 'Bracket assembly', components: [{ objectId: 1, transform: T(0, 0, 0) }, { objectId: 2, transform: T(0, 6, 0) }] }],
  [{ objectId: 3, transform: T(4, 2, 0) }], 'centimeter',
)));
console.log('wrote Batch_tray.3mf, Assembly_cm.3mf');
