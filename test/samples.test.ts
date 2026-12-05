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

const dir = 'public/samples';
const manifest = JSON.parse(readFileSync(`${dir}/manifest.json`, 'utf8')) as SampleManifest;
const read = (s: SampleEntry) => { const b = readFileSync(`${dir}/${s.file}`); return importBuffer(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, s.file); };
const MIN_WALL = 0.8;

/** Issue kinds raised for one sample, as the app would raise them (topology + wall thickness + units). */
function kinds(s: SampleEntry): string[] {
  const r = read(s);
  const b = emptyBuild('generic-sls', 'polymer-pbf');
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
  return [...new Set(meshIssues(b, (id) => ins.get(id), (id) => info.get(id)).map((i) => i.kind))];
}

describe('sample library', () => {
  it('manifest matches the files on disk, within the size budget', () => {
    const files = readdirSync(dir).filter((f) => f !== 'manifest.json').sort();
    expect(manifest.samples.map((s) => s.file).sort()).toEqual(files);
    for (const s of manifest.samples) {
      const size = readFileSync(`${dir}/${s.file}`).byteLength;
      expect(s.bytes).toBe(size);
      expect(size).toBeLessThan(100 * 1024);
    }
    expect(manifest.samples.reduce((a, s) => a + s.bytes, 0)).toBeLessThan(800 * 1024);
    const ids = new Set(manifest.samples.map((s) => s.id));
    for (const id of [...manifest.sets.starter, ...manifest.sets.issues]) expect(ids.has(id)).toBe(true);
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
      // only the planted issue, except that a part in inches is also thin everywhere
      expect(k.filter((x) => x !== s.issue && !(s.issue === 'units' && x === 'thin-wall'))).toEqual([]);
    });
  }

  it('the Advent tray keeps its placed copies', () => {
    const r = read(manifest.samples.find((s) => s.id === 'adventTray')!);
    expect(r.parts.map((p) => p.placements.length)).toEqual([1, 3, 2, 3]);
  });

  const mesh = (id: string): Mesh => read(manifest.samples.find((s) => s.id === id)!).parts[0].mesh;
  it('repair closes the cracked bauble and turns the inside-out star back', () => {
    for (const [id, clean] of [['crackedBauble', 'bauble'], ['insideOutStar', 'star']] as const) {
      const fixed = analyzeMesh(repairMesh(mesh(id)).mesh);
      expect(fixed.watertight).toBe(true);
      expect(fixed.flippedEdges).toBe(0);
      const v = analyzeMesh(mesh(clean)).volume;
      expect(Math.abs(fixed.volume - v) / v).toBeLessThan(0.02);
    }
  });

  it('repair leaves the gingerbread pair non-manifold (fix in CAD)', () => {
    expect(analyzeMesh(repairMesh(mesh('gingerbreadPair')).mesh).nonManifoldEdges).toBeGreaterThan(0);
  });
});
