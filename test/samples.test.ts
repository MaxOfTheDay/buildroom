import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { importBuffer } from '../src/io/import';
import { inspectMesh } from '../src/geometry/inspect';
import { wallThickness } from '../src/geometry/thickness';
import { analyzeMesh } from '../src/geometry/analysis';
import { repairMesh } from '../src/geometry/repair';
import { bounds, type Mesh } from '../src/geometry/mesh';
import { meshIssues } from '../src/core/issues/mesh-issues';
import { emptyBuild, translation } from '../src/core/model/build';
import type { MeshInfo, MeshInspection } from '../src/core/model/types';
import type { SampleEntry, SampleManifest } from '../src/io/samples';
import { polymerPbf } from '../src/tech/polymer-pbf';
import { getMachine, DEFAULT_MACHINE_ID } from '../src/machines';

const dir = 'public/samples';
const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8')) as SampleManifest;
const read = (s: SampleEntry) => { const b = readFileSync(`${dir}/${s.file}`); return importBuffer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, s.file); };
const MIN_WALL = 0.8;

/** Issue kinds raised for one sample on the default machine, as the app would raise them (topology, wall thickness, units, volume). */
function kinds(s: SampleEntry): string[] {
  const r = read(s);
  const b = emptyBuild(DEFAULT_MACHINE_ID, 'polymer-pbf');
  const ins = new Map<string, MeshInspection>(), info = new Map<string, MeshInfo>();
  r.parts.forEach((p, k) => {
    const id = `m${k}`, i = inspectMesh(id, p.mesh), t = wallThickness(p.mesh, MIN_WALL);
    const thin: number[] = [];
    t.perTriangle.forEach((v, tri) => { if (v < MIN_WALL) thin.push(tri); });
    ins.set(id, { ...i, thickness: { minWall: MIN_WALL, perTriangle: t.perTriangle, done: 1, thin: Uint32Array.from(thin) } });
    info.set(id, { id, triangles: p.mesh.indices.length / 3, bounds: bounds(p.mesh), lodTriangles: [] });
    b.parts[`p${k}`] = { id: `p${k}`, name: p.name, source: { fileName: s.file, format: r.format }, unitsDetected: r.units, meshId: id, quantity: 1 };
    b.instances[`i${k}`] = { id: `i${k}`, partId: `p${k}`, transform: translation([0, 0, 0]), locked: false };
  });
  const volume = polymerPbf.validators[0](b, getMachine(DEFAULT_MACHINE_ID), { info: (id: string) => info.get(id) } as never) as { kind: string; severity: string }[];
  lastIssues = [...meshIssues(b, (id) => ins.get(id), (id) => info.get(id)), ...volume] as { kind: string; severity: string }[];
  return [...new Set(lastIssues.map((i) => i.kind))];
}

/** Severity the app gives the planted issue (the manifest repeats it for the gallery badge). */
function issueSeverity(s: SampleEntry): string | undefined { return lastIssues.find((i) => i.kind === s.issue)?.severity; }
let lastIssues: { kind: string; severity: string }[] = [];

describe('sample library', () => {
  it('manifest matches the files on disk, within the size budget', () => {
    const files = readdirSync(dir).filter((f) => f !== 'manifest.json' && f !== 'thumbs').sort();
    expect(manifest.samples.map((s) => s.file).sort()).toEqual(files);
    expect(readdirSync(`${dir}/thumbs`).sort()).toEqual([...manifest.samples.map((s) => s.thumb), manifest.build.thumb].map((t) => t.replace('thumbs/', '')).sort());
    for (const s of manifest.samples) {
      const size = readFileSync(`${dir}/${s.file}`).byteLength;
      expect(s.bytes).toBe(size);
      expect(size).toBeLessThan(100 * 1024);
    }
    expect(manifest.samples.reduce((a, s) => a + s.bytes, 0)).toBeLessThan(600 * 1024);
    expect(new Set(manifest.samples.map((s) => s.id)).size).toBe(manifest.samples.length);
  });

  it('the sample build is a manageable first build: a few fixable issues, nothing unfixable', () => {
    const by = new Map(manifest.samples.map((s) => [s.id, s]));
    const picked = manifest.build.parts.map((p) => by.get(p.id)!);
    expect(picked.every(Boolean)).toBe(true);
    const copies = manifest.build.parts.reduce((a, p) => a + p.copies, 0);
    expect(manifest.build.copies).toBe(copies);
    expect(copies).toBeGreaterThanOrEqual(15);
    expect(copies).toBeLessThanOrEqual(30);
    const issues = picked.filter((s) => s.issue).map((s) => s.issue);
    expect(manifest.build.issues).toBe(issues.length);
    expect(issues.length).toBeGreaterThanOrEqual(2);
    expect(issues.length).toBeLessThanOrEqual(4);
    // fixable in the app: repair, scale, or a warning to look at; never one that needs CAD or another machine
    for (const k of issues) expect(['open-edges', 'flipped-normals', 'units', 'thin-wall']).toContain(k);
  });

  for (const s of manifest.samples.filter((x) => x.group === 'clean')) {
    it(`clean sample ${s.name} raises no issues`, () => {
      expect(kinds(s)).toEqual([]);
      for (const p of read(s).parts) expect(analyzeMesh(p.mesh)).toMatchObject({ watertight: true, shells: 1, degenerateTriangles: 0 });
    });
  }

  for (const s of manifest.samples.filter((x) => x.group === 'issues')) {
    it(`${s.name} raises its planted issue (${s.issue})`, () => {
      const k = kinds(s);
      expect(k).toContain(s.issue);
      expect(s.severity).toBe(issueSeverity(s));
      // only the planted issue, except that a part in inches is also thin everywhere
      expect(k.filter((x) => x !== s.issue && !(s.issue === 'units' && x === 'thin-wall'))).toEqual([]);
    });
  }

  it('the gift box 3MF holds box and lid, placed apart', () => {
    const r = read(manifest.samples.find((s) => s.id === 'giftBox')!);
    expect(r.units).toBe('mm');
    expect(r.parts.map((p) => p.name)).toEqual(['Gift box', 'Gift box lid']);
    expect(r.parts.map((p) => p.placements.length)).toEqual([1, 1]);
  });

  const mesh = (id: string): Mesh => read(manifest.samples.find((s) => s.id === id)!).parts[0].mesh;
  it('repair closes the cracked bauble and turns the inside-out star back', () => {
    for (const id of ['crackedBauble', 'insideOutStar']) {
      const fixed = analyzeMesh(repairMesh(mesh(id)).mesh);
      expect(fixed.watertight).toBe(true);
      expect(fixed.flippedEdges).toBe(0);
      expect(fixed.volume).toBeGreaterThan(0);
    }
  });

  it('repair leaves the gingerbread pair non-manifold (fix in CAD)', () => {
    expect(analyzeMesh(repairMesh(mesh('gingerbreadPair')).mesh).nonManifoldEdges).toBeGreaterThan(0);
  });
});
