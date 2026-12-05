/**
 * Generates src/machines/profiles/*.json from the researched build-volume table
 * (docs/research/pbf-build-volumes.csv). Only the build volume, its shape and its source come
 * from the table; every other machine value stays 0 / empty (unknown) and "verified" stays false.
 *
 *   npx tsx scripts/machines-from-csv.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';

const CSV = 'docs/research/pbf-build-volumes.csv';
const FAMILIES = new Set(['polymer-pbf', 'metal-pbf']);
const OUT = 'src/machines/profiles';
/** Keep ids that builds already reference. */
const ID_OVERRIDES: Record<string, string> = { 'EOS|EOS P 396': 'eos-p396' };
/** Research notes that are not about the machine itself. */
const SKIP_NOTES = new Set(['Legacy; current M1 profile', 'See notes']);

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

const slug = (s: string) => s.toLowerCase().replace(/\+/g, ' plus').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const [header, ...rows] = parseCsv(readFileSync(CSV, 'utf8'));
const col = (r: string[], name: string) => r[header.indexOf(name)]?.trim() ?? '';
const seen = new Set<string>();
for (const r of rows) {
  const vendor = col(r, 'manufacturer');
  const rawModel = col(r, 'model');
  const model = rawModel.startsWith(`${vendor} `) || rawModel.startsWith(`${vendor}-`) ? rawModel.slice(vendor.length + 1) : rawModel;
  const id = ID_OVERRIDES[`${vendor}|${rawModel}`] ?? slug(`${vendor} ${model}`);
  if (seen.has(id)) throw new Error(`Duplicate id ${id}`);
  seen.add(id);
  const [x, y, z] = ['x_mm', 'y_mm', 'z_mm'].map((k) => Number(col(r, k)));
  if (![x, y, z].every((v) => Number.isFinite(v) && v > 0)) throw new Error(`Bad volume for ${id}`);
  const status = col(r, 'status');
  if (status !== 'manufacturer' && status !== 'unconfirmed') throw new Error(`Bad status for ${id}: ${status}`);
  const shape = col(r, 'shape');
  if (shape !== 'box' && shape !== 'cylinder') throw new Error(`Bad shape for ${id}: ${shape}`);
  const family = col(r, 'family') || 'polymer-pbf';
  if (!FAMILIES.has(family)) throw new Error(`Bad family for ${id}: ${family}`);
  const note = col(r, 'note');
  const profile = {
    id,
    vendor,
    model,
    technology: family,
    process: col(r, 'technology'),
    buildVolume: { x, y, z },
    buildVolumeShape: shape,
    origin: 'center-bottom',
    keepOut: [],
    defaults: { minSpacing: 0, layerThickness: 0 },
    materials: [],
    outputs: ['3mf-build', 'job-summary'],
    verified: false,
    source: col(r, 'source_url'),
    sourceLabel: col(r, 'source_label'),
    sourceStatus: status,
    ...(note && !SKIP_NOTES.has(note) ? { note } : {}),
  };
  writeFileSync(`${OUT}/${id}.json`, JSON.stringify(profile, null, 2) + '\n');
}
console.log(`Wrote ${seen.size} profiles to ${OUT}`);
