import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseStl } from '../src/io/importers/stl';
import { inspectMesh } from '../src/geometry/inspect';
import { meshIssues } from '../src/core/issues/mesh-issues';
import { emptyBuild, translation } from '../src/core/model/build';
import type { MeshInfo, MeshInspection } from '../src/core/model/types';
import { bounds } from '../src/geometry/mesh';

const load = (f: string) => { const b = readFileSync(`test/fixtures/${f}`); return parseStl(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); };

function buildWith(files: string[]) {
  const b = emptyBuild('generic-sls', 'polymer-pbf');
  const ins = new Map<string, MeshInspection>(), info = new Map<string, MeshInfo>();
  files.forEach((f, k) => {
    const m = load(f), id = `m${k}`;
    ins.set(id, inspectMesh(id, m));
    const bb = bounds(m);
    info.set(id, { id, triangles: m.indices.length / 3, bounds: bb, lodTriangles: [] });
    b.parts[`p${k}`] = { id: `p${k}`, name: f, source: { fileName: f, format: 'stl' }, unitsDetected: 'mm', meshId: id, quantity: 1 };
    b.instances[`i${k}`] = { id: `i${k}`, partId: `p${k}`, transform: translation([0, 0, 0]), locked: false };
  });
  return meshIssues(b, (id) => ins.get(id), (id) => info.get(id));
}

describe('mesh issues', () => {
  it('flags the broken fixtures with located, fixable issues and nothing on clean parts', () => {
    const issues = buildWith(['broken_Bracket_holes.stl', 'broken_Housing_flipped.stl', 'Bracket_L_v3.stl', 'Grip.stl']);
    const by = (p: string) => issues.filter((i) => i.partId === p).map((i) => i.kind);
    expect(by('p0')).toEqual(['open-edges']);
    expect(by('p1')).toEqual(['flipped-normals']);
    expect(by('p2')).toEqual([]);
    expect(by('p3')).toEqual([]);
    const holes = issues.find((i) => i.kind === 'open-edges')!;
    expect(holes.instanceId).toBe('i0');
    expect(holes.location?.triangles?.length).toBeGreaterThan(0);
    expect(holes.title).toBe('Open edges');
    expect(holes.detail).toMatch(/2 holes/);
    expect(issues.find((i) => i.kind === 'flipped-normals')!.location?.triangles?.length).toBe(10);
    for (const i of issues) expect(i.fixCommandId).toBe('parts.repair');
  });
});
