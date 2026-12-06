/**
 * Writes the built-in sample library to public/samples/ (served with the app): Christmas-themed
 * parts in several formats, some with one planted issue each, a thumbnail per sample, and
 * manifest.json with the "Christmas workshop" sample build. Run with `npm run samples`; the output is committed.
 */
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { shapes, toMesh } from './samples/shapes';
import { renderThumb } from './samples/thumb';
import { writeStl } from '../src/io/importers/stl';
import { write3mfXml, CONTENT_TYPES, ROOT_RELS } from '../src/io/writers/3mf';
import { bounds, type Mesh } from '../src/geometry/mesh';
import type { SampleManifest, SampleEntry } from '../src/io/samples';

const dir = 'public/samples';
rmSync(dir, { recursive: true, force: true });
mkdirSync(`${dir}/thumbs`, { recursive: true });

const s = await shapes();
const entries: SampleEntry[] = [];

// --- writers ---
const stl = (file: string, mesh: Mesh) => writeFileSync(`${dir}/${file}`, Buffer.from(writeStl(mesh)));
const obj = (file: string, mesh: Mesh) => {
  const out: string[] = ['# Buildroom sample (generated)'];
  const p = mesh.positions, ix = mesh.indices;
  for (let v = 0; v < p.length; v += 3) out.push(`v ${+p[v].toFixed(5)} ${+p[v + 1].toFixed(5)} ${+p[v + 2].toFixed(5)}`);
  for (let t = 0; t < ix.length; t += 3) out.push(`f ${ix[t] + 1} ${ix[t + 1] + 1} ${ix[t + 2] + 1}`);
  writeFileSync(`${dir}/${file}`, out.join('\n') + '\n');
};
const T = (x: number, y: number, z = 0) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const threeMf = (file: string, objects: { name: string; mesh: Mesh; at: [number, number] }[]) =>
  writeFileSync(`${dir}/${file}`, Buffer.from(zipSync({
    '[Content_Types].xml': strToU8(CONTENT_TYPES), '_rels/.rels': strToU8(ROOT_RELS),
    '3D/3dmodel.model': strToU8(write3mfXml(objects.map((o, k) => ({ id: k + 1, name: o.name, mesh: o.mesh })), objects.map((o, k) => ({ objectId: k + 1, transform: T(...o.at) })))),
  }, { level: 9 })));

/** Record a sample: thumbnail from its meshes (as they sit in the file), size and bytes from disk. */
const SEVERITY: Record<string, 'error' | 'warning'> = { 'open-edges': 'error', 'flipped-normals': 'error', 'non-manifold': 'error', 'out-of-volume': 'error', 'thin-wall': 'warning', units: 'warning' };
const add = (e: Omit<SampleEntry, 'bytes' | 'thumb' | 'size' | 'severity'>, meshes: Mesh[], offsets?: [number, number, number][]) => {
  const thumb = `thumbs/${e.id}.png`;
  writeFileSync(`${dir}/${thumb}`, renderThumb(meshes.map((mesh, k) => ({ mesh, offset: offsets?.[k] }))));
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  meshes.forEach((m, k) => { const b = bounds(m), o = offsets?.[k] ?? [0, 0, 0]; for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], b.min[a] + o[a]); hi[a] = Math.max(hi[a], b.max[a] + o[a]); } });
  entries.push({ ...e, ...(e.issue ? { severity: SEVERITY[e.issue] } : {}), thumb, size: hi.map((v, a) => Math.round((v - lo[a]) * 10) / 10) as [number, number, number], bytes: statSync(`${dir}/${e.file}`).size });
};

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
const tree = toMesh(s.tree()), topper = toMesh(s.starTopper()), hook = toMesh(s.hook()), snowflake = toMesh(s.snowflake()), cane = toMesh(s.candyCane());
stl('Christmas tree.stl', tree);
add({ id: 'tree', file: 'Christmas tree.stl', name: 'Christmas tree', format: 'STL', group: 'clean', description: 'Three tiers on a trunk, 85 mm tall.' }, [tree]);
stl('Star topper.stl', topper);
add({ id: 'starTopper', file: 'Star topper.stl', name: 'Star topper', format: 'STL', group: 'clean', description: 'Upright star with a socket that slides onto a tree.' }, [topper]);
stl('Ornament hook.stl', hook);
add({ id: 'hook', file: 'Ornament hook.stl', name: 'Ornament hook', format: 'STL', group: 'clean', description: 'Small S-hook. Add a dozen and auto-nest them.' }, [hook]);
stl('Snowflake.stl', snowflake);
add({ id: 'snowflake', file: 'Snowflake.stl', name: 'Snowflake', format: 'STL', group: 'clean', description: 'Flat flake with 3 mm arms.' }, [snowflake]);
stl('Candy cane.stl', cane);
add({ id: 'candyCane', file: 'Candy cane.stl', name: 'Candy cane', format: 'STL', group: 'clean', description: 'Round tube bent into a hook.' }, [cane]);
const box = toMesh(s.giftBox()), lid = toMesh(s.giftLid());
threeMf('Gift box.3mf', [{ name: 'Gift box', mesh: box, at: [-35, 0] }, { name: 'Gift box lid', mesh: lid, at: [35, 0] }]);
add({ id: 'giftBox', file: 'Gift box.3mf', name: 'Gift box', format: '3MF', group: 'clean', description: 'Box and lid in one 3MF, placed side by side.' }, [box, lid], [[-35, 0, 0], [35, 0, 0]]);

// --- parts with planted issues ---
const bauble = toMesh(s.bauble());
const cracked = keepTriangles(bauble, (t) => dist(centroid(bauble, t), [30, 0, 30]) > 7);
stl('Cracked bauble.stl', cracked);
add({ id: 'crackedBauble', file: 'Cracked bauble.stl', name: 'Cracked bauble', format: 'STL', group: 'issues', issue: 'open-edges', description: 'A hole in its side. Repair closes it in one click.' }, [cracked]);

const star = toMesh(s.star());
const insideOut = flipTriangles(star, (t) => centroid(star, t)[1] > 30);
stl('Inside-out star.stl', insideOut);
add({ id: 'insideOutStar', file: 'Inside-out star.stl', name: 'Inside-out star', format: 'STL', group: 'issues', issue: 'flipped-normals', description: 'One point faces inwards. Repair turns it back.' }, [insideOut]);

const fragile = toMesh(s.snowflake(0.5, 2));
stl('Fragile snowflake.stl', fragile);
add({ id: 'fragileSnowflake', file: 'Fragile snowflake.stl', name: 'Fragile snowflake', format: 'STL', group: 'issues', issue: 'thin-wall', description: '0.5 mm arms, thinner than the minimum wall. Colour by wall thickness shows where.' }, [fragile]);

const pair = merge(s.gingerbreadPair());
stl('Gingerbread pair.stl', pair);
add({ id: 'gingerbreadPair', file: 'Gingerbread pair.stl', name: 'Gingerbread pair', format: 'STL', group: 'issues', issue: 'non-manifold', description: 'Two figures touching along a single edge. Fix it in CAD.' }, [pair]);

const bellInches = scaled(toMesh(s.bell()), 1 / 25.4);
obj('Bell in inches.obj', bellInches);
add({ id: 'bellInches', file: 'Bell in inches.obj', name: 'Bell in inches', format: 'OBJ', group: 'issues', issue: 'units', description: 'Modelled in inches, so it arrives 2 mm wide. Set its file units to inches.' }, [bellInches]);

const giant = scaled(tree, 8);
stl('Giant tree.stl', giant);
add({ id: 'giantTree', file: 'Giant tree.stl', name: 'Giant tree', format: 'STL', group: 'issues', issue: 'out-of-volume', description: '680 mm tall, taller than most machines. Scale it down or pick a bigger machine.' }, [giant]);

// --- the sample build ---
const buildParts = [
  { id: 'tree', copies: 1 }, { id: 'starTopper', copies: 2 }, { id: 'hook', copies: 12 }, { id: 'candyCane', copies: 4 },
  { id: 'crackedBauble', copies: 2 }, { id: 'bellInches', copies: 1 }, { id: 'fragileSnowflake', copies: 2 },
];
// thumbnail: one of each part (the bell at its intended size), side by side
const buildMeshes: Record<string, Mesh> = { tree, starTopper: topper, hook, candyCane: cane, crackedBauble: cracked, bellInches: scaled(bellInches, 25.4), fragileSnowflake: fragile };
// rows of about 150 mm, so the picture stays roughly square
let x = 0, y = 0, rowDepth = 0;
const row = buildParts.map(({ id }) => {
  const m = buildMeshes[id], b = bounds(m), w = b.max[0] - b.min[0], d = b.max[1] - b.min[1];
  if (x > 0 && x + w > 150) { x = 0; y -= rowDepth + 10; rowDepth = 0; }
  const at: [number, number, number] = [x - b.min[0], y - b.max[1], -b.min[2]];
  x += w + 10; rowDepth = Math.max(rowDepth, d);
  return { mesh: m, offset: at };
});
writeFileSync(`${dir}/thumbs/build.png`, renderThumb(row, 240));

const manifest: SampleManifest = {
  version: 2,
  samples: entries,
  build: {
    name: 'Christmas workshop',
    parts: buildParts,
    copies: buildParts.reduce((a, p) => a + p.copies, 0),
    issues: buildParts.filter((p) => entries.find((e) => e.id === p.id)?.issue).length,
    thumb: 'thumbs/build.png',
  },
};
writeFileSync(`${dir}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
const total = entries.reduce((a, e) => a + e.bytes, 0);
for (const e of entries) console.log(`  ${e.file.padEnd(24)} ${(e.bytes / 1024).toFixed(1).padStart(6)} KB  thumb ${(statSync(`${dir}/${e.thumb}`).size / 1024).toFixed(1)} KB`);
console.log(`${entries.length} samples, ${(total / 1024).toFixed(0)} KB`);
