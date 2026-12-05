/**
 * Spike 3 — 3D nesting: the 186-instance test build on an EOS P 396 volume.
 * Run: npm run spike:nesting   (writes spikes/nesting/results.json and the
 * best layout to spikes/viewport/public/nest.json for the viewport spike)
 */
import { writeFileSync } from 'node:fs';
import { buildCatalogue } from '../geometry/parts';
import { nest, type NestOptions, type NestResult } from '../../src/nesting/heightmap-nest';
import { transformMesh, bounds } from '../../src/geometry/mesh';

const parts = await buildCatalogue(48);
const volume = { x: 340, y: 340, z: 600 }; // build volume used in the mockups; verify per machine
const base: NestOptions = { volume, voxel: 3, spacing: 3, wallMargin: 10, rotations: 'all', stride: 2, order: 'volume' };

const runs: [string, Partial<NestOptions>][] = [
  ['voxel 3 mm, 12 orientations, largest volume first', {}],
  ['voxel 3 mm, 12 orientations, tallest first', { order: 'height' }],
  ['voxel 3 mm, 12 orientations, largest footprint first', { order: 'footprint' }],
  ['voxel 3 mm, Z rotation only', { rotations: 'z-only' }],
  ['voxel 4 mm, 12 orientations (faster)', { voxel: 4 }],
  ['voxel 2 mm, 12 orientations, stride 3 (finer)', { voxel: 2, stride: 3 }],
];

const results: (Omit<NestResult, 'placements'> & { label: string; placed: number; overlaps: number; outside: number })[] = [];
let best: NestResult | undefined;
for (const [label, o] of runs) {
  const r = nest(parts, { ...base, ...o });
  const check = validate(r);
  results.push({ label, placed: r.placements.length, unplaced: r.unplaced, buildHeight: +r.buildHeight.toFixed(1), density: +(r.density * 100).toFixed(2), ms: Math.round(r.ms), ...check });
  console.log(`${label.padEnd(52)} placed ${r.placements.length}/186 · height ${r.buildHeight.toFixed(0)} mm · density ${(r.density * 100).toFixed(1)}% · ${(r.ms / 1000).toFixed(1)} s · overlaps ${check.overlaps} · outside ${check.outside}`);
  if (!r.unplaced.length && (!best || r.buildHeight < best.buildHeight)) best = r;
}

/** Independent check: fine voxel occupancy of the real transformed meshes (1 mm, surface samples per column). */
function validate(r: NestResult) {
  const byId = Object.fromEntries(parts.map((p) => [p.id, p]));
  let outside = 0;
  const cols = new Map<number, [number, number, number][]>(); // column -> [zmin, zmax, instance]
  r.placements.forEach((pl, inst) => {
    const m = transformMesh(byId[pl.partId].mesh, pl.matrix);
    const b = bounds(m);
    if (b.min[0] < -volume.x / 2 - 1e-3 || b.max[0] > volume.x / 2 + 1e-3 || b.min[1] < -volume.y / 2 - 1e-3 || b.max[1] > volume.y / 2 + 1e-3 || b.min[2] < -1e-3 || b.max[2] > volume.z + 1e-3) outside++;
    // per-column z range from vertex + edge-midpoint samples at 1 mm columns
    const local = new Map<number, [number, number]>();
    const p = m.positions, ix = m.indices;
    for (let t = 0; t < ix.length / 3; t++) {
      const a = ix[t * 3] * 3, bb = ix[t * 3 + 1] * 3, c = ix[t * 3 + 2] * 3;
      const s = Math.max(1, Math.ceil(Math.max(Math.hypot(p[bb] - p[a], p[bb + 1] - p[a + 1]), Math.hypot(p[c] - p[a], p[c + 1] - p[a + 1])) / 0.5));
      for (let u = 0; u <= s; u++) for (let w = 0; w <= s - u; w++) {
        const l1 = u / s, l2 = w / s, l0 = 1 - l1 - l2;
        const x = l0 * p[a] + l1 * p[bb] + l2 * p[c], y = l0 * p[a + 1] + l1 * p[bb + 1] + l2 * p[c + 1], z = l0 * p[a + 2] + l1 * p[bb + 2] + l2 * p[c + 2];
        const key = Math.floor(x + 200) * 1000 + Math.floor(y + 200);
        const cur = local.get(key);
        if (!cur) local.set(key, [z, z]); else { if (z < cur[0]) cur[0] = z; if (z > cur[1]) cur[1] = z; }
      }
    }
    for (const [k, [z0, z1]] of local) (cols.get(k) ?? cols.set(k, []).get(k)!).push([z0, z1, inst]);
  });
  const pairs = new Set<string>();
  for (const list of cols.values()) {
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const [a0, a1, ai] = list[i], [b0, b1, bi] = list[j];
      if (ai !== bi && a0 < b1 - 0.01 && b0 < a1 - 0.01) pairs.add(ai < bi ? `${ai}-${bi}` : `${bi}-${ai}`);
    }
  }
  return { overlaps: pairs.size, outside };
}

// Stress: four times the quantities (744 instances) to fill most of the volume.
const big = parts.map((p) => ({ ...p, quantity: p.quantity * 4 }));
const rb = nest(big, base);
const stress = { label: 'stress: 4x quantities (744 instances), voxel 3 mm, 12 orientations', placed: rb.placements.length, unplaced: rb.unplaced.length, buildHeight: +rb.buildHeight.toFixed(1), density: +(rb.density * 100).toFixed(2), ms: Math.round(rb.ms) };
console.log(`${stress.label}: placed ${stress.placed}/744 · height ${rb.buildHeight.toFixed(0)} mm · density ${stress.density}% · ${(rb.ms / 1000).toFixed(1)} s`);

const totalVolume = parts.reduce((s, p) => s + p.volume * p.quantity, 0);
writeFileSync('spikes/nesting/results.json', JSON.stringify({ date: new Date().toISOString(), env: `Node ${process.version}, ${process.arch}`, buildVolume: volume, partVolumeCm3: Math.round(totalVolume / 1000), runs: results, stress }, null, 2));
// The viewport spike shows the full-chamber stress layout.
writeFileSync('spikes/viewport/public/nest.json', JSON.stringify({ volume, buildHeight: rb.buildHeight, density: rb.density, placements: rb.placements }));
console.log('\nwritten spikes/nesting/results.json and spikes/viewport/public/nest.json (stress layout)');
