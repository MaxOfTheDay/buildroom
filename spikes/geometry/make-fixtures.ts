/**
 * Writes the test part catalogue as STL fixtures, plus deliberately broken
 * variants, to test/fixtures/. Also writes the compact part set used by the
 * viewport spike (spikes/viewport/public/parts.json).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildCatalogue } from './parts';
import { writeStl } from '../../src/io/importers/stl';
import type { Mesh } from '../../src/geometry/mesh';

const dir = 'test/fixtures';
mkdirSync(dir, { recursive: true });

const parts = await buildCatalogue(48);
for (const p of parts) writeFileSync(`${dir}/${p.id}.stl`, Buffer.from(writeStl(p.mesh)));

// Broken variants: open holes (drop triangles) and flipped normals.
const byId = Object.fromEntries(parts.map((p) => [p.id, p]));
const dropTriangles = (m: Mesh, ids: number[]): Mesh => {
  const drop = new Set(ids);
  const keep: number[] = [];
  for (let t = 0; t < m.indices.length / 3; t++) if (!drop.has(t)) keep.push(m.indices[t * 3], m.indices[t * 3 + 1], m.indices[t * 3 + 2]);
  return { positions: m.positions, indices: Uint32Array.from(keep) };
};
const flip = (m: Mesh, ids: number[]): Mesh => {
  const ix = m.indices.slice();
  for (const t of ids) [ix[t * 3 + 1], ix[t * 3 + 2]] = [ix[t * 3 + 2], ix[t * 3 + 1]];
  return { positions: m.positions, indices: ix };
};
const bracket = byId.Bracket_L_v3.mesh;
const n = bracket.indices.length / 3;
writeFileSync(`${dir}/broken_Bracket_holes.stl`, Buffer.from(writeStl(dropTriangles(bracket, [5, 6, Math.floor(n / 2), Math.floor(n / 2) + 1]))));
writeFileSync(`${dir}/broken_Housing_flipped.stl`, Buffer.from(writeStl(flip(byId.Housing_top.mesh, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]))));

// Compact part set for the viewport spike (rounded to 0.01 mm), at typical
// CAD-export density (128 segments per circle).
const viewParts = await buildCatalogue(128);
const json = viewParts.map((p) => ({
  id: p.id,
  quantity: p.quantity,
  volume: Math.round(p.volume),
  positions: Array.from(p.mesh.positions, (v) => Math.round(v * 100) / 100),
  indices: Array.from(p.mesh.indices),
}));
mkdirSync('spikes/viewport/public', { recursive: true });
writeFileSync('spikes/viewport/public/parts.json', JSON.stringify(json));

const tris = parts.reduce((s, p) => s + p.mesh.indices.length / 3, 0);
const instTris = parts.reduce((s, p) => s + (p.mesh.indices.length / 3) * p.quantity, 0);
console.log(`${parts.length} parts, ${parts.reduce((s, p) => s + p.quantity, 0)} instances`);
console.log(`unique triangles ${tris}, triangles in one full build ${instTris}`);
for (const p of parts) console.log(`  ${p.id.padEnd(14)} x${String(p.quantity).padEnd(3)} ${String(p.mesh.indices.length / 3).padStart(7)} tris  ${(p.volume / 1000).toFixed(1)} cm³`);
