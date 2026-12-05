import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { polymerPbf } from '../src/tech/polymer-pbf';
import { metalPbfStub } from '../src/tech/metal-pbf';
import { getTechnology } from '../src/tech';
import { emptyBuild, translation } from '../src/core/model/build';
import { getMachine } from '../src/machines';
import type { MeshInfo } from '../src/core/model/types';

const info: MeshInfo = { id: 'm', triangles: 12, bounds: { min: [-10, -10, 0], max: [10, 10, 20] }, lodTriangles: [12] };

describe('technology modules', () => {
  it('polymer flags instances outside a known volume, and only then', () => {
    const b = emptyBuild('generic-sls', 'polymer-pbf');
    b.parts.p = { id: 'p', name: 'x', source: { fileName: 'x', format: 'stl' }, unitsDetected: 'mm', meshId: 'm', quantity: 2, analysis: { triangles: 12, volume: 8000, watertight: true, shells: 1, openEdges: 0, flippedTriangles: 0 } };
    b.instances.a = { id: 'a', partId: 'p', transform: translation([0, 0, 0]), locked: false };
    b.instances.b = { id: 'b', partId: 'p', transform: translation([95, 0, 0]), locked: false };
    const m = getMachine('generic-sls');
    const ctx = { info: () => info };
    expect(polymerPbf.validators.flatMap((v) => v(b, m, ctx))).toEqual([]); // unknown volume: nothing to check against
    b.machineOverrides.buildVolume = { x: 200, y: 200, z: 100 };
    const issues = polymerPbf.validators.flatMap((v) => v(b, m, ctx));
    expect(issues.map((i) => [i.kind, i.instanceId])).toEqual([['out-of-volume', 'b']]);
    expect(issues[0].location?.point).toEqual([95, 0, 10]);
    const metrics = Object.fromEntries(polymerPbf.metrics(b, m, ctx).map((x) => [x.id, x.value]));
    expect(metrics.instances).toBe(2);
    expect(metrics.height).toBe(20);
    expect(metrics.density).toBeCloseTo((100 * 16000) / (200 * 200 * 20), 5);
  });
  it('metal is a stub with a support stage and is not wired in', () => {
    expect(metalPbfStub.stages).toContain('support');
    expect(polymerPbf.stages).not.toContain('support');
    expect(getTechnology('metal-pbf')).toBeUndefined();
  });
  it('core, viewport and app name no process or machine (CLAUDE.md §1.4)', () => {
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    for (const f of ['src/core', 'src/viewport', 'src/app'].flatMap(walk).filter((f) => !f.endsWith('bench.ts'))) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/\b(SLS|MJF|EOS|PA ?12|P 396|Fuse)\b/);
    }
  });
});
