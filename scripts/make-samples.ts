/**
 * Writes the built-in sample library to public/samples/ (served with the app):
 * clean Christmas parts, one 3MF tray with placed copies, and parts with planted issues
 * for the Inspect stage. Run with `npm run samples`; the output is committed.
 */
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { shapes, toMesh } from './samples/shapes';
import { writeStl } from '../src/io/importers/stl';
import { write3mfXml, CONTENT_TYPES, ROOT_RELS } from '../src/io/importers/3mf';
import type { Mesh } from '../src/geometry/mesh';
import type { SampleManifest, SampleEntry } from '../src/io/samples';

const dir = 'public/samples';
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

const s = await shapes();
const entries: SampleEntry[] = [];
const stl = (file: string, mesh: Mesh) => writeFileSync(`${dir}/${file}`, Buffer.from(writeStl(mesh)));
const add = (e: Omit<SampleEntry, 'bytes'>) => entries.push({ ...e, bytes: statSync(`${dir}/${e.file}`).size });

// --- helpers that break a clean mesh in one known way ---
const centroid = (m: Mesh, t: number): [number, number, number] => {
  const c: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) { const v = m.indices[t * 3 + k] * 3; for (let a = 0; a < 3; a++) c[a] += m.positions[v + a] / 3; }
  return c;
};
const keepTriangles = (m: Mesh, keep: (t: number) => boolean): Mesh => {
  const out: number[] = [];
  for (let t = 0; t < m.indices.length / 3; t++) if (keep(t)) out.push(m.indices[t * 3], m.indices[t * 3 + 1], m.indices[t * 3 + 2]);
  return { positions: m.positions, indices: Uint32Array.from(out) };
};
const flipTriangles = (m: Mesh, flip: (t: number) => boolean): Mesh => {
  const ix = m.indices.slice();
  for (let t = 0; t < ix.length / 3; t++) if (flip(t)) [ix[t * 3 + 1], ix[t * 3 + 2]] = [ix[t * 3 + 2], ix[t * 3 + 1]];
  return { positions: m.positions, indices: ix };
};
const scaled = (m: Mesh, f: number): Mesh => ({ positions: m.positions.map((v) => v * f), indices: m.indices });
const merge = (ms: Mesh[]): Mesh => {
  let off = 0;
  const pos: number[] = [], ix: number[] = [];
  for (const m of ms) { pos.push(...m.positions); for (const i of m.indices) ix.push(i + off); off += m.positions.length / 3; }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(ix) };
};
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// --- clean parts ---
const clean = {
  bauble: toMesh(s.bauble()),
  star: toMesh(s.star()),
  tree: toMesh(s.tree()),
  snowflake: toMesh(s.snowflake()),
  gingerbread: toMesh(s.gingerbread()),
  bell: toMesh(s.bell()),
  candyCane: toMesh(s.candyCane()),
};
const cleanList: [keyof typeof clean, string, string, SampleEntry['icon'], string][] = [
  ['bauble', 'Bauble.stl', 'Bauble', 'bauble', 'Sphere with a cap and a hanging loop.'],
  ['star', 'Star.stl', 'Star', 'star', 'Flat five-point star with a hanging hole.'],
  ['tree', 'Christmas_tree.stl', 'Christmas tree', 'tree', 'Three stacked cones on a trunk, star on top.'],
  ['snowflake', 'Snowflake.stl', 'Snowflake', 'snowflake', 'Six-armed flake, 3 mm arms, lying flat.'],
  ['gingerbread', 'Gingerbread.stl', 'Gingerbread figure', 'gingerbread', 'Flat figure with raised buttons and eyes.'],
  ['bell', 'Bell.stl', 'Bell', 'bell', 'Open bell with a clapper and a hanging loop.'],
  ['candyCane', 'Candy_cane.stl', 'Candy cane', 'candy-cane', 'Round tube bent into a hook.'],
];
for (const [key, file, name, icon, description] of cleanList) { stl(file, clean[key]); add({ id: key, file, name, icon, group: 'clean', description }); }

// 3MF tray: a tree with stars, baubles and snowflakes placed around it.
const T = (x: number, y: number, z = 0) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const RZ = (deg: number, x: number, y: number) => { const c = Math.cos((deg * Math.PI) / 180), s2 = Math.sin((deg * Math.PI) / 180); return [c, s2, 0, 0, -s2, c, 0, 0, 0, 0, 1, 0, x, y, 0, 1]; };
writeFileSync(`${dir}/Advent_tray.3mf`, Buffer.from(zipSync({
  '[Content_Types].xml': strToU8(CONTENT_TYPES), '_rels/.rels': strToU8(ROOT_RELS),
  '3D/3dmodel.model': strToU8(write3mfXml(
    [{ id: 1, name: 'Christmas tree', mesh: clean.tree }, { id: 2, name: 'Star', mesh: clean.star }, { id: 3, name: 'Bauble', mesh: clean.bauble }, { id: 4, name: 'Snowflake', mesh: clean.snowflake }],
    [{ objectId: 1, transform: T(0, 0) },
     { objectId: 2, transform: T(-90, 70) }, { objectId: 2, transform: RZ(36, 0, 90) }, { objectId: 2, transform: T(90, 70) },
     { objectId: 3, transform: T(-80, -40) }, { objectId: 3, transform: T(80, -40) },
     { objectId: 4, transform: T(-60, -110) }, { objectId: 4, transform: RZ(30, 30, -110) }, { objectId: 4, transform: T(110, -120) }],
  )),
}, { level: 9 })));
add({ id: 'adventTray', file: 'Advent_tray.3mf', name: 'Advent tray', icon: 'gift', group: 'clean', description: '3MF with nine placed copies of four parts; keeps its own layout.' });

// --- parts with planted issues ---
const crack: [number, number, number] = [30, 0, 30];
stl('Cracked_bauble.stl', keepTriangles(clean.bauble, (t) => dist(centroid(clean.bauble, t), crack) > 7));
add({ id: 'crackedBauble', file: 'Cracked_bauble.stl', name: 'Cracked bauble', icon: 'bauble', group: 'issues', issue: 'open-edges', description: 'A hole in the side of the sphere. Repair fills it.' });

stl('Inside_out_star.stl', flipTriangles(clean.star, (t) => { const c = centroid(clean.star, t); return c[1] > 34; }));
add({ id: 'insideOutStar', file: 'Inside_out_star.stl', name: 'Inside-out star', icon: 'star', group: 'issues', issue: 'flipped-normals', description: 'The top point faces inwards. Repair turns it back.' });

stl('Fragile_snowflake.stl', toMesh(s.snowflake(0.5, 2)));
add({ id: 'fragileSnowflake', file: 'Fragile_snowflake.stl', name: 'Fragile snowflake', icon: 'snowflake', group: 'issues', issue: 'thin-wall', description: '0.5 mm arms, below the 0.8 mm minimum wall. Shows in the wall-thickness view.' });

stl('Gingerbread_pair.stl', merge(s.gingerbreadPair()));
add({ id: 'gingerbreadPair', file: 'Gingerbread_pair.stl', name: 'Gingerbread pair', icon: 'gingerbread', group: 'issues', issue: 'non-manifold', description: 'Two figures touching along one edge only. Needs a fix in CAD.' });

stl('Bell_in_inches.stl', scaled(clean.bell, 1 / 25.4));
add({ id: 'bellInches', file: 'Bell_in_inches.stl', name: 'Bell in inches', icon: 'bell', group: 'issues', issue: 'units', description: 'Modelled in inches, so it imports about 2 mm across. Scale it by 25.4.' });

const manifest: SampleManifest = {
  version: 1,
  samples: entries,
  sets: {
    starter: ['tree', 'star', 'bauble', 'snowflake', 'gingerbread', 'bell', 'candyCane'],
    issues: entries.filter((e) => e.group === 'issues').map((e) => e.id),
  },
};
writeFileSync(`${dir}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
const total = entries.reduce((a, e) => a + e.bytes, 0);
for (const e of entries) console.log(`  ${e.file.padEnd(24)} ${(e.bytes / 1024).toFixed(1).padStart(6)} KB`);
console.log(`${entries.length} samples, ${(total / 1024).toFixed(0)} KB`);
