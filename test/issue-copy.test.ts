import { describe, expect, it } from 'vitest';
import { meshIssues } from '../src/core/issues/mesh-issues';
import { keepOutIssues } from '../src/core/issues/keep-out';
import { placementFailed } from '../src/core/issues/placement';
import { groupIssues } from '../src/core/issues/group';
import { issueCopyProblems, issueText, ISSUE_HINTS } from '../src/core/issues/copy';
import { emptyBuild, translation } from '../src/core/model/build';
import type { Issue, MeshInfo, MeshInspection } from '../src/core/model/types';
import { polymerPbf } from '../src/tech/polymer-pbf';
import { getMachine } from '../src/machines';

/** One part with every mesh issue at once, so every producer's copy is checked. */
function everyMeshIssue(): Issue[] {
  const b = emptyBuild('generic-sls', 'polymer-pbf');
  b.parts.p = { id: 'p', name: 'Star', source: { fileName: 'star.stl', format: 'stl' }, unitsDetected: 'unknown', meshId: 'm', quantity: 1 };
  b.instances.i = { id: 'i', partId: 'p', transform: translation([0, 0, 0]), locked: false };
  // a part whose units are known: its walls are reported (on the unitless tiny one they wait for the units)
  b.parts.q = { id: 'q', name: 'Bell', source: { fileName: 'bell.stl', format: 'stl' }, unitsDetected: 'mm', meshId: 'm', quantity: 1 };
  b.instances.j = { id: 'j', partId: 'q', transform: translation([50, 0, 0]), locked: false };
  const ins: MeshInspection = { meshId: 'm', triangles: 100, openEdges: 12345, holes: 678, nonManifoldEdges: 9, flippedTriangles: 1, degenerateTriangles: 3, shells: 1, volume: 1,
    edgeProblemTriangles: new Uint32Array([1]), flipped: new Uint32Array([2]),
    thickness: { minWall: 0.8, perTriangle: new Float32Array([0.123, 5]), done: 0.5, thin: new Uint32Array([0]) } };
  const info: MeshInfo = { id: 'm', triangles: 100, bounds: { min: [0, 0, 0], max: [2, 1, 1] }, lodTriangles: [] };
  return [
    ...meshIssues(b, () => ins, () => info, () => ({ check: 'thickness', message: 'out of memory' })),
    placementFailed(new Error('worker stopped')),
  ];
}

describe('issue copy', () => {
  it('every producer writes a short title, a fact as detail and the why as a hint', () => {
    const issues = everyMeshIssue();
    expect([...new Set(issues.map((i) => i.kind))].sort()).toEqual(['check-failed', 'degenerate', 'flipped-normals', 'non-manifold', 'open-edges', 'placement-check-failed', 'thin-wall', 'units']);
    for (const i of issues) expect(issueCopyProblems(i), i.kind).toEqual([]);
    for (const [k, h] of Object.entries(ISSUE_HINTS)) expect(issueCopyProblems({ title: 'X', hint: h }), k).toEqual([]);
    expect(issues.find((i) => i.kind === 'open-edges')!.detail).toBe('12,345 edges · 678 holes');
    expect(issues.find((i) => i.kind === 'thin-wall')!.detail).toMatch(/^0\.12 mm \(min 0\.8 mm\) · measuring$/);
  });

  it('the technology module and keep-out follow the same rules', () => {
    const machine = { ...getMachine('eos-p396')!, keepOut: [{ min: [-200, -200, 0], max: [200, 200, 10] }] } as never;
    const b = emptyBuild('eos-p396', 'polymer-pbf');
    b.parts.p = { id: 'p', name: 'Sleigh', source: { fileName: 's.stl', format: 'stl' }, unitsDetected: 'mm', meshId: 'm', quantity: 1 };
    b.instances.i = { id: 'i', partId: 'p', transform: translation([300, 0, 0]), locked: false };
    const info = () => ({ id: 'm', triangles: 1, bounds: { min: [-10, -10, 0], max: [10, 10, 10] }, lodTriangles: [] }) as MeshInfo;
    const out = polymerPbf.validators[0](b, machine, { info } as never) as Issue[];
    expect(out[0].title).toBe('Outside build volume');
    expect(out[0].detail).toBe('140 mm over');
    const ko = keepOutIssues({ ...b, instances: { i: { ...b.instances.i, transform: translation([0, 0, 0]) } } }, machine, info);
    for (const i of [...out, ...ko]) expect(issueCopyProblems(i), i.kind).toEqual([]);
  });

  it('flags long or sentence-like copy', () => {
    expect(issueCopyProblems({ title: 'Sticks out of the build volume.' })).toHaveLength(2);
    expect(issueCopyProblems({ title: 'Thin walls', detail: 'Walls down to 0.4 mm. Thicken them.' })).toHaveLength(1);
  });

  it('groups by kind and severity, one row per part and detail, one fix when one command fixes all', () => {
    const vol = (id: string, part: string, detail: string): Issue => ({ id, severity: 'error', kind: 'out-of-volume', partId: part, instanceId: id, title: 'Outside build volume', detail, fixCommandId: 'build.autoNest' });
    const units = (part: string): Issue => ({ id: `${part}:u`, severity: 'warning', kind: 'units', partId: part, title: 'Possibly wrong units', detail: '2 mm across', fixCommandId: 'parts.setUnits' });
    const g = groupIssues([vol('a', 'star', '12 mm over'), vol('b', 'star', '12 mm over'), vol('c', 'bell', '3 mm over'), units('p1'), units('p2')]);
    expect(g.map((x) => [x.title, x.summary, x.rows.length, x.groupFix])).toEqual([
      ['Outside build volume', '3 copies', 2, 'build.autoNest'],
      ['Possibly wrong units', '2 parts', 2, undefined],
    ]);
    expect(g[0].rows[0].issues).toHaveLength(2);
    expect(issueText(g[0].issues[0])).toBe('Outside build volume: 12 mm over');
  });
});

describe('units in doubt', () => {
  it('holds size checks (thin walls) until the units are set, and reports them after', () => {
    const issues = everyMeshIssue();
    const of = (partId: string) => issues.filter((i) => i.partId === partId).map((i) => i.kind);
    expect(of('p')).toContain('units');
    expect(of('p')).not.toContain('thin-wall');
    expect(of('q')).toContain('thin-wall');
  });
});
